import { readFile, writeFile, mkdir, readdir, rm, rename } from 'fs/promises';
import { existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

// ── Paths ─────────────────────────────────────────────────────────────────────

const SKILLS_DIR = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../skills',
);
const USAGE_FILE = path.join(SKILLS_DIR, '.usage.json');
const ARCHIVE_DIR = path.join(SKILLS_DIR, '.archive');

// ── Constants ─────────────────────────────────────────────────────────────────

const MAX_SKILL_SIZE        = 100_000; // chars (~36k tokens)
const MAX_NAME_LENGTH       = 64;
const MAX_DESCRIPTION_LENGTH = 1024;
const NAME_PATTERN          = /^[a-z0-9][a-z0-9._-]*$/;
const IDENTITY_SKILLS       = new Set(['doer', 'reviewer', 'receiver']);
const DEFAULT_SKILL_INDEX_LIMIT = 40;

// Skills allowed via `skill_manage create/edit/delete` are in org-scoped subdirs.
// Identity skills (doer/reviewer/receiver) can only be patched, never deleted.
const AGENT_SKILLS_DIR_PREFIX = 'agent-skills';

// ── Types ─────────────────────────────────────────────────────────────────────

export interface SkillFrontmatter {
    name: string;
    description: string;
    version?: string;
    author?: string;
    license?: string;
    metadata?: {
        lens?: {
            role?: string;
            tags?: string[];
            category?: string;
            related_skills?: string[];
            evolution?: {
                mutable_sections?: string[];
                immutable_sections?: string[];
            };
        };
    };
}

export interface SkillMeta {
    name: string;
    description: string;
    version: string;
    category: string;
    tags: string[];
    state: 'active' | 'stale' | 'archived';
    createdBy: 'system' | 'agent';
    useCount: number;
    lastActivityAt: string | null;
    pinned: boolean;
}

export interface SkillDetail extends SkillMeta {
    body: string;
    frontmatter: SkillFrontmatter;
    path: string;
}

export interface SkillManageResult {
    ok: boolean;
    message: string;
    skill?: SkillMeta;
}

// ── Frontmatter parsing ───────────────────────────────────────────────────────

function parseFrontmatter(raw: string): { frontmatter: SkillFrontmatter; body: string } | null {
    if (!raw.startsWith('---')) return null;
    const end = raw.indexOf('\n---\n', 3);
    if (end === -1) return null;

    const yaml = raw.slice(3, end).trim();
    const body = raw.slice(end + 5).trim();

    // Minimal YAML parser for the fields we care about
    const fm: Record<string, any> = {};
    const lines = yaml.split('\n');
    let i = 0;

    while (i < lines.length) {
        const line = lines[i];
        const kv = line.match(/^([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
        if (!kv) { i++; continue; }

        const key = kv[1];
        const val = kv[2].trim();

        if (val === '' || val === '|' || val === '>') {
            const blockLines: string[] = [];
            const block: Record<string, any> = {};
            let sawNestedKey = false;
            i++;
            while (i < lines.length && /^\s{2}/.test(lines[i])) {
                const sub = lines[i].match(/^\s{2}([a-zA-Z_][a-zA-Z0-9_]*)\s*:\s*(.*)$/);
                if (sub) {
                    sawNestedKey = true;
                    block[sub[1]] = parseYamlValue(sub[2].trim(), lines, i);
                } else {
                    blockLines.push(lines[i].replace(/^\s{2}/, ''));
                }
                i++;
            }
            fm[key] = sawNestedKey ? block : blockLines.join(val === '|' ? '\n' : ' ').trim();
            continue;
        }

        fm[key] = parseYamlValue(val, lines, i);
        i++;
    }

    if (!fm.name || !fm.description) return null;

    return {
        frontmatter: fm as SkillFrontmatter,
        body,
    };
}

function parseYamlValue(val: string, _lines: string[], _i: number): any {
    if (val.startsWith('[') && val.endsWith(']')) {
        return val.slice(1, -1).split(',').map(s => s.trim().replace(/['"]/g, ''));
    }
    if (val.startsWith('"') || val.startsWith("'")) {
        return val.replace(/^['"]|['"]$/g, '');
    }
    if (val === 'true') return true;
    if (val === 'false') return false;
    if (/^\d+$/.test(val)) return Number(val);
    return val;
}

// ── Usage tracking ────────────────────────────────────────────────────────────

type UsageMap = Record<string, {
    state: 'active' | 'stale' | 'archived';
    createdBy: 'system' | 'agent';
    useCount: number;
    viewCount: number;
    patchCount: number;
    createdAt: string;
    lastActivityAt: string | null;
    pinned: boolean;
}>;

async function loadUsage(): Promise<UsageMap> {
    try {
        const raw = await readFile(USAGE_FILE, 'utf8');
        return JSON.parse(raw);
    } catch {
        return {};
    }
}

async function saveUsage(usage: UsageMap): Promise<void> {
    const tmp = `${USAGE_FILE}.${process.pid}.${Date.now()}.tmp`;
    await writeFile(tmp, JSON.stringify(usage, null, 2), 'utf8');
    await rename(tmp, USAGE_FILE);
}

async function touchUsage(name: string, field: 'useCount' | 'viewCount' | 'patchCount'): Promise<void> {
    const usage = await loadUsage();
    if (!usage[name]) {
        usage[name] = {
            state: 'active',
            createdBy: IDENTITY_SKILLS.has(name) ? 'system' : 'agent',
            useCount: 0,
            viewCount: 0,
            patchCount: 0,
            createdAt: new Date().toISOString(),
            lastActivityAt: null,
            pinned: false,
        };
    }
    usage[name][field] = (usage[name][field] ?? 0) + 1;
    usage[name].lastActivityAt = new Date().toISOString();
    if (usage[name].state === 'stale') usage[name].state = 'active';
    await saveUsage(usage);
}

// ── Skill discovery ───────────────────────────────────────────────────────────

async function findSkillPath(name: string): Promise<string | null> {
    // Identity skills are at src/skills/<name>/SKILL.md
    const identity = path.join(SKILLS_DIR, name, 'SKILL.md');
    if (existsSync(identity)) return identity;

    // Agent-created skills are nested under agent-skills/<orgId>/<name>/SKILL.md
    // We search all org dirs
    const agentBase = path.join(SKILLS_DIR, AGENT_SKILLS_DIR_PREFIX);
    if (!existsSync(agentBase)) return null;
    try {
        const orgs = await readdir(agentBase);
        for (const org of orgs) {
            const p = path.join(agentBase, org, name, 'SKILL.md');
            if (existsSync(p)) return p;
        }
    } catch { /* ignore */ }
    return null;
}

// ── Skills index cache ────────────────────────────────────────────────────────
// Compact name+description index per orgId, rebuilt on mutation or TTL expiry.
// Mirrors Hermes build_skills_system_prompt() two-layer cache strategy.

interface IndexCacheEntry { prompt: string; builtAt: number; }
const INDEX_TTL_MS = 5 * 60 * 1000; // 5 min — matches Anthropic prompt-cache TTL
const _indexCache = new Map<string, IndexCacheEntry>();

// ── Public API ────────────────────────────────────────────────────────────────

export class SkillService {

    /**
     * Build a compact skill index block for injection into the system prompt.
     * Format: <available_skills>\n  - name: description\n</available_skills>
     *
     * Cached per orgId with a 5-minute TTL. Explicitly invalidated by any
     * mutation (create/edit/patch/delete). On cache hit the cost is a Map
     * lookup — no disk I/O, no file parsing.
     */
    static async buildIndexPrompt(orgId?: string): Promise<string> {
        const key = orgId ?? '_system';
        const cached = _indexCache.get(key);
        if (cached && Date.now() - cached.builtAt < INDEX_TTL_MS) {
            return cached.prompt;
        }

        const skills = await SkillService.listSkills(orgId);
        if (skills.length === 0) {
            _indexCache.set(key, { prompt: '', builtAt: Date.now() });
            return '';
        }

        const lines = skills
            .filter(s => s.state === 'active')
            .map(s => `  - ${s.name}: ${s.description}`)
            .join('\n');

        const prompt = lines
            ? `<available_skills>\n${lines}\n</available_skills>`
            : '';

        _indexCache.set(key, { prompt, builtAt: Date.now() });
        return prompt;
    }

    static async buildRelevantIndexPrompt(
        orgId: string | undefined,
        query: string,
        limit = DEFAULT_SKILL_INDEX_LIMIT,
    ): Promise<string> {
        const skills = (await SkillService.listSkills(orgId)).filter(s => s.state === 'active');
        if (skills.length === 0) return '';

        const terms = new Set(
            query
                .toLowerCase()
                .split(/[^a-z0-9._-]+/)
                .filter((term) => term.length >= 3),
        );
        const scored = skills
            .map((skill) => {
                const haystack = [
                    skill.name,
                    skill.description,
                    skill.category,
                    ...skill.tags,
                ].join(' ').toLowerCase();
                let score = skill.pinned ? 8 : 0;
                for (const term of terms) {
                    if (skill.name.toLowerCase().includes(term)) score += 6;
                    if (haystack.includes(term)) score += 2;
                }
                if (IDENTITY_SKILLS.has(skill.name)) score += 4;
                return { skill, score };
            })
            .sort((a, b) => b.score - a.score || a.skill.name.localeCompare(b.skill.name));

        const selected = scored
            .filter((entry, index) => entry.score > 0 || index < Math.min(limit, 12))
            .slice(0, Math.max(1, limit))
            .map(({ skill }) => `  - ${skill.name}: ${skill.description}`)
            .join('\n');

        return selected
            ? `<available_skills source="relevant-index" total="${skills.length}" shown="${selected.split('\n').length}">\n${selected}\n</available_skills>\nUse skill_view with the exact skill name before relying on a skill body.`
            : '';
    }

    /** Drop the cached index for an org (or all orgs) after a skill mutation. */
    static invalidateIndexCache(orgId?: string): void {
        if (orgId) {
            _indexCache.delete(orgId);
            _indexCache.delete('_system'); // system index includes all orgs
        } else {
            _indexCache.clear();
        }
    }

    static async listSkills(orgId?: string): Promise<SkillMeta[]> {
        const usage = await loadUsage();
        const results: SkillMeta[] = [];
        const seen = new Set<string>();

        const addSkill = async (skillPath: string, createdBy: 'system' | 'agent', pinnedOverride?: boolean) => {
            const raw = await readFile(skillPath, 'utf8');
            const parsed = parseFrontmatter(raw);
            if (!parsed) return;
            const name = parsed.frontmatter.name;
            if (seen.has(name)) return;
            const u = usage[name];
            if (u?.state === 'archived') return;
            seen.add(name);
            results.push({
                name,
                description: parsed.frontmatter.description,
                version: parsed.frontmatter.version ?? '1.0.0',
                category: parsed.frontmatter.metadata?.lens?.category ?? (createdBy === 'system' ? 'system' : 'domain'),
                tags: parsed.frontmatter.metadata?.lens?.tags ?? [],
                state: u?.state ?? 'active',
                createdBy,
                useCount: u?.useCount ?? 0,
                lastActivityAt: u?.lastActivityAt ?? null,
                pinned: pinnedOverride ?? (u?.pinned ?? false),
            });
        };

        const systemEntries = await readdir(SKILLS_DIR, { withFileTypes: true });
        for (const entry of systemEntries) {
            if (!entry.isDirectory()) continue;
            if (entry.name.startsWith('.') || entry.name === AGENT_SKILLS_DIR_PREFIX) continue;
            const skillPath = path.join(SKILLS_DIR, entry.name, 'SKILL.md');
            if (!existsSync(skillPath)) continue;
            await addSkill(skillPath, 'system', IDENTITY_SKILLS.has(entry.name) ? true : undefined);
        }

        // Agent-created skills (global + org-scoped)
        const agentBase = path.join(SKILLS_DIR, AGENT_SKILLS_DIR_PREFIX);
        const scanDirs: string[] = [];
        if (existsSync(agentBase)) {
            try {
                const orgs = await readdir(agentBase);
                for (const org of orgs) {
                    if (!orgId || org === orgId || org === '_global') {
                        scanDirs.push(path.join(agentBase, org));
                    }
                }
            } catch { /* ignore */ }
        }

        for (const dir of scanDirs) {
            try {
                const entries = await readdir(dir);
                for (const entry of entries) {
                    const skillPath = path.join(dir, entry, 'SKILL.md');
                    if (!existsSync(skillPath)) continue;
                    await addSkill(skillPath, 'agent');
                }
            } catch { /* ignore */ }
        }

        return results;
    }

    static async viewSkill(name: string): Promise<SkillDetail | null> {
        const skillPath = await findSkillPath(name);
        if (!skillPath) return null;

        const raw = await readFile(skillPath, 'utf8');
        const parsed = parseFrontmatter(raw);
        if (!parsed) return null;

        await touchUsage(name, 'viewCount');

        const usage = await loadUsage();
        const u = usage[name];
        return {
            name,
            description: parsed.frontmatter.description,
            version: parsed.frontmatter.version ?? '1.0.0',
            category: parsed.frontmatter.metadata?.lens?.category ?? 'domain',
            tags: parsed.frontmatter.metadata?.lens?.tags ?? [],
            state: u?.state ?? 'active',
            createdBy: IDENTITY_SKILLS.has(name) ? 'system' : 'agent',
            useCount: u?.useCount ?? 0,
            lastActivityAt: u?.lastActivityAt ?? null,
            pinned: u?.pinned ?? IDENTITY_SKILLS.has(name),
            body: parsed.body,
            frontmatter: parsed.frontmatter,
            path: skillPath,
        };
    }

    static async createSkill(
        name: string,
        content: string,
        orgId: string,
    ): Promise<SkillManageResult> {
        if (!NAME_PATTERN.test(name) || name.length > MAX_NAME_LENGTH) {
            return { ok: false, message: `Invalid skill name "${name}". Use lowercase letters, digits, hyphens, underscores, dots. Max ${MAX_NAME_LENGTH} chars.` };
        }
        if (IDENTITY_SKILLS.has(name)) {
            return { ok: false, message: `"${name}" is a protected identity skill. Use patch to improve it.` };
        }
        if (content.length > MAX_SKILL_SIZE) {
            return { ok: false, message: `Skill content exceeds maximum size of ${MAX_SKILL_SIZE} characters.` };
        }

        const parsed = parseFrontmatter(content);
        if (!parsed) {
            return { ok: false, message: 'Invalid SKILL.md: must start with --- frontmatter block containing name and description.' };
        }
        if (parsed.frontmatter.description.length > MAX_DESCRIPTION_LENGTH) {
            return { ok: false, message: `Description exceeds ${MAX_DESCRIPTION_LENGTH} characters.` };
        }

        const existing = await findSkillPath(name);
        if (existing) {
            return { ok: false, message: `Skill "${name}" already exists. Use edit or patch to update it.` };
        }

        const skillDir = path.join(SKILLS_DIR, AGENT_SKILLS_DIR_PREFIX, orgId, name);
        await mkdir(skillDir, { recursive: true });
        await writeFile(path.join(skillDir, 'SKILL.md'), content, 'utf8');

        const usage = await loadUsage();
        usage[name] = {
            state: 'active',
            createdBy: 'agent',
            useCount: 0,
            viewCount: 0,
            patchCount: 0,
            createdAt: new Date().toISOString(),
            lastActivityAt: new Date().toISOString(),
            pinned: false,
        };
        await saveUsage(usage);

        const meta: SkillMeta = {
            name,
            description: parsed.frontmatter.description,
            version: parsed.frontmatter.version ?? '1.0.0',
            category: parsed.frontmatter.metadata?.lens?.category ?? 'domain',
            tags: parsed.frontmatter.metadata?.lens?.tags ?? [],
            state: 'active',
            createdBy: 'agent',
            useCount: 0,
            lastActivityAt: new Date().toISOString(),
            pinned: false,
        };

        SkillService.invalidateIndexCache(orgId);
        return { ok: true, message: `Skill "${name}" created.`, skill: meta };
    }

    static async editSkill(name: string, content: string): Promise<SkillManageResult> {
        if (content.length > MAX_SKILL_SIZE) {
            return { ok: false, message: `Skill content exceeds maximum size of ${MAX_SKILL_SIZE} characters.` };
        }

        const parsed = parseFrontmatter(content);
        if (!parsed) {
            return { ok: false, message: 'Invalid SKILL.md: must start with --- frontmatter block containing name and description.' };
        }

        const skillPath = await findSkillPath(name);
        if (!skillPath) {
            return { ok: false, message: `Skill "${name}" not found.` };
        }

        await writeFile(skillPath, content, 'utf8');
        await touchUsage(name, 'patchCount');
        SkillService.invalidateIndexCache();
        return { ok: true, message: `Skill "${name}" updated.` };
    }

    static async patchSkill(
        name: string,
        oldString: string,
        newString: string,
        replaceAll = false,
    ): Promise<SkillManageResult> {
        const skillPath = await findSkillPath(name);
        if (!skillPath) {
            return { ok: false, message: `Skill "${name}" not found.` };
        }

        const raw = await readFile(skillPath, 'utf8');

        if (!raw.includes(oldString)) {
            // Fuzzy match: normalize whitespace
            const normalized = raw.replace(/\s+/g, ' ');
            const normalizedOld = oldString.replace(/\s+/g, ' ');
            if (!normalized.includes(normalizedOld)) {
                return { ok: false, message: `String not found in skill "${name}". Check exact text including whitespace.` };
            }
        }

        const updated = replaceAll
            ? raw.split(oldString).join(newString)
            : raw.replace(oldString, newString);

        if (updated.length > MAX_SKILL_SIZE) {
            return { ok: false, message: `Patched skill would exceed maximum size of ${MAX_SKILL_SIZE} characters.` };
        }

        const parsed = parseFrontmatter(updated);
        if (!parsed) {
            return { ok: false, message: 'Patch would invalidate frontmatter. Patch rejected.' };
        }

        await writeFile(skillPath, updated, 'utf8');
        await touchUsage(name, 'patchCount');
        SkillService.invalidateIndexCache();
        return { ok: true, message: `Skill "${name}" patched successfully.` };
    }

    static async deleteSkill(name: string): Promise<SkillManageResult> {
        if (IDENTITY_SKILLS.has(name)) {
            return { ok: false, message: `"${name}" is a protected identity skill and cannot be deleted.` };
        }

        const usage = await loadUsage();
        if (usage[name]?.pinned) {
            return { ok: false, message: `Skill "${name}" is pinned and cannot be deleted.` };
        }

        const skillPath = await findSkillPath(name);
        if (!skillPath) {
            return { ok: false, message: `Skill "${name}" not found.` };
        }

        const skillDir = path.dirname(skillPath);

        // Archive instead of hard delete
        await mkdir(ARCHIVE_DIR, { recursive: true });
        const archiveDest = path.join(ARCHIVE_DIR, `${name}-${Date.now()}`);
        // Move: write then delete
        const content = await readFile(skillPath, 'utf8');
        await mkdir(archiveDest, { recursive: true });
        await writeFile(path.join(archiveDest, 'SKILL.md'), content, 'utf8');
        await rm(skillDir, { recursive: true, force: true });

        if (usage[name]) {
            usage[name].state = 'archived';
            usage[name].lastActivityAt = new Date().toISOString();
            await saveUsage(usage);
        }

        SkillService.invalidateIndexCache();
        return { ok: true, message: `Skill "${name}" archived (recoverable from .archive/).` };
    }

    static async touchUse(name: string): Promise<void> {
        await touchUsage(name, 'useCount');
    }

    static async getUsage(name: string) {
        const usage = await loadUsage();
        return usage[name] ?? null;
    }

    static async getCuratorStatus(orgId?: string): Promise<{
        totalAgentCreated: number;
        active: number;
        stale: number;
        archived: number;
        pinned: number;
        skills: SkillMeta[];
    }> {
        const [usage, visibleSkills] = await Promise.all([
            loadUsage(),
            this.listSkills(orgId),
        ]);
        const agentUsage = Object.values(usage).filter((u) => u.createdBy === 'agent');
        const archived = agentUsage.filter((u) => u.state === 'archived').length;
        const pinned = agentUsage.filter((u) => u.pinned).length;

        return {
            totalAgentCreated: visibleSkills.filter((s) => s.createdBy === 'agent').length + archived,
            active: visibleSkills.filter((s) => s.createdBy === 'agent' && s.state === 'active').length,
            stale: visibleSkills.filter((s) => s.createdBy === 'agent' && s.state === 'stale').length,
            archived,
            pinned,
            skills: visibleSkills.filter((s) => s.createdBy === 'agent'),
        };
    }

    static async previewCuratorTransitions(
        staleAfterDays = 30,
        archiveAfterDays = 90,
    ): Promise<{ name: string; from: string; to: string; idleDays: number }[]> {
        const usage = await loadUsage();
        const now = Date.now();
        const transitions: { name: string; from: string; to: string; idleDays: number }[] = [];

        for (const [name, u] of Object.entries(usage)) {
            if (u.pinned || u.createdBy === 'system' || u.state === 'archived') continue;

            const last = u.lastActivityAt ? new Date(u.lastActivityAt).getTime() : new Date(u.createdAt).getTime();
            const idleDays = Math.floor((now - last) / (1000 * 60 * 60 * 24));

            if (u.state === 'stale' && idleDays > archiveAfterDays) {
                transitions.push({ name, from: u.state, to: 'archived', idleDays });
            } else if (u.state === 'active' && idleDays > staleAfterDays) {
                transitions.push({ name, from: u.state, to: 'stale', idleDays });
            }
        }

        return transitions;
    }

    // ── Curator: apply automatic lifecycle transitions ─────────────────────────

    /**
     * Returns true only when the named skill lives under the agent-skills directory
     * (i.e. it was created by an agent, not shipped as a system skill).
     * Used by SelfEvolutionService to prevent writes to system-level skills.
     */
    static isAgentOwnedSkill(name: string, orgId: string): boolean {
        const agentPath = path.join(SKILLS_DIR, AGENT_SKILLS_DIR_PREFIX, orgId, name, 'SKILL.md');
        return existsSync(agentPath);
    }

    static async runCuratorTransitions(
        staleAfterDays = 30,
        archiveAfterDays = 90,
    ): Promise<{ staled: string[]; archived: string[] }> {
        const usage = await loadUsage();
        const now = Date.now();
        const staled: string[] = [];
        const archived: string[] = [];

        for (const [name, u] of Object.entries(usage)) {
            if (u.pinned || u.createdBy === 'system') continue;
            if (u.state === 'archived') continue;

            const last = u.lastActivityAt ? new Date(u.lastActivityAt).getTime() : new Date(u.createdAt).getTime();
            const idleDays = (now - last) / (1000 * 60 * 60 * 24);

            if (u.state === 'stale' && idleDays > archiveAfterDays) {
                u.state = 'archived';
                archived.push(name);
            } else if (u.state === 'active' && idleDays > staleAfterDays) {
                u.state = 'stale';
                staled.push(name);
            }
        }

        if (staled.length || archived.length) await saveUsage(usage);
        return { staled, archived };
    }
}
