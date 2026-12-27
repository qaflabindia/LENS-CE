import { readFile, rename, stat, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export type PolicyManagementState = 'MANAGED_HERE' | 'MANAGED_ELSEWHERE' | 'PLATFORM_ENFORCED';

export interface BuiltInPolicyFamily {
    id: string;
    name: string;
    description: string;
    version: number;
    builtIn: true;
    managementState: PolicyManagementState;
    controlPlane: string;
    enforcementPoints: string[];
    rules: string[];
    filename: string;
    updatedAt: string;
}

export interface BuiltInPolicyDocument extends BuiltInPolicyFamily {
    markdown: string;
    body: string;
}

const POLICY_IDS = [
    'execution-validation',
    'capability-access',
    'models-cost',
    'network-filesystem',
    'secrets-credentials',
    'autonomy-approvals',
    'evidence-retention',
    'precedence-exceptions',
] as const;

const POLICY_ID_SET = new Set<string>(POLICY_IDS);
const MANAGEMENT_STATES = new Set<PolicyManagementState>([
    'MANAGED_HERE',
    'MANAGED_ELSEWHERE',
    'PLATFORM_ENFORCED',
]);
const BUNDLED_POLICIES_DIR = path.resolve(
    path.dirname(fileURLToPath(import.meta.url)),
    '../policies/built-in',
);
const POLICIES_DIR = process.env.LENS_POLICY_DOCUMENTS_DIR
    ? path.resolve(process.env.LENS_POLICY_DOCUMENTS_DIR)
    : BUNDLED_POLICIES_DIR;
const MAX_POLICY_SIZE = 50_000;
const RUNTIME_PLACEHOLDERS = new Set([
    'profileName',
    'profileVersion',
    'profileSource',
    'protectedExtensions',
    'requireRoundTripCheck',
    'requireValidatorExitCodeZero',
    'requireSeparateValidatedOutput',
    'requireVisualEvidence',
]);

function scalar(frontmatter: string, key: string): string {
    const match = frontmatter.match(new RegExp(`^${key}:\\s*(.+)$`, 'm'));
    if (!match) throw new Error(`Policy frontmatter requires ${key}.`);
    return match[1].trim().replace(/^['"]|['"]$/g, '');
}

function stringArray(frontmatter: string, key: string): string[] {
    const value = scalar(frontmatter, key);
    let parsed: unknown;
    try {
        parsed = JSON.parse(value);
    } catch {
        throw new Error(`Policy frontmatter ${key} must be a JSON string array.`);
    }
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string' || !item.trim())) {
        throw new Error(`Policy frontmatter ${key} must contain non-empty strings.`);
    }
    return parsed.map((item) => item.trim());
}

function sectionBullets(body: string, heading: string): string[] {
    const lines = body.split('\n');
    const start = lines.findIndex((line) => line.trim() === `## ${heading}`);
    if (start === -1) throw new Error(`Policy body requires a "## ${heading}" section.`);
    const section = lines.slice(start + 1);
    const nextHeading = section.findIndex((line) => line.startsWith('## '));
    const bullets = (nextHeading === -1 ? section : section.slice(0, nextHeading))
        .map((line) => line.match(/^\s*-\s+(.+)$/)?.[1]?.trim())
        .filter((value): value is string => Boolean(value));
    if (bullets.length === 0) throw new Error(`Policy "## ${heading}" requires at least one rule.`);
    return bullets;
}

function parseDocument(id: string, markdown: string, updatedAt: string): BuiltInPolicyDocument {
    if (!markdown.startsWith('---\n')) throw new Error(`Policy ${id} requires YAML frontmatter.`);
    const frontmatterEnd = markdown.indexOf('\n---\n', 4);
    if (frontmatterEnd === -1) throw new Error(`Policy ${id} has invalid YAML frontmatter.`);
    const frontmatter = markdown.slice(4, frontmatterEnd);
    const body = markdown.slice(frontmatterEnd + 5).trim();
    if (/<\/?runtime_policy_hub\b|<\/?policy_document\b/i.test(body)) {
        throw new Error(`Policy ${id} cannot contain reserved runtime policy tags.`);
    }
    const placeholders = [...body.matchAll(/\{\{([a-zA-Z0-9]+)\}\}/g)].map((match) => match[1]);
    const unsupported = placeholders.find((placeholder) => !RUNTIME_PLACEHOLDERS.has(placeholder));
    if (unsupported) throw new Error(`Policy ${id} contains unsupported placeholder "${unsupported}".`);
    const documentId = scalar(frontmatter, 'id');
    if (documentId !== id) throw new Error(`Policy id must remain "${id}".`);
    const managementState = scalar(frontmatter, 'managementState') as PolicyManagementState;
    if (!MANAGEMENT_STATES.has(managementState)) {
        throw new Error(`Policy ${id} has an invalid managementState.`);
    }
    const version = Number(scalar(frontmatter, 'version'));
    if (!Number.isInteger(version) || version < 1) throw new Error(`Policy ${id} requires a positive integer version.`);

    return {
        id,
        name: scalar(frontmatter, 'name'),
        description: scalar(frontmatter, 'description'),
        version,
        builtIn: true,
        managementState,
        controlPlane: scalar(frontmatter, 'controlPlane'),
        enforcementPoints: stringArray(frontmatter, 'enforcementPoints'),
        rules: sectionBullets(body, 'Rules'),
        filename: `${id}.md`,
        updatedAt,
        markdown,
        body,
    };
}

function policyPath(id: string): string {
    if (!POLICY_ID_SET.has(id)) throw new Error('Built-in policy document not found.');
    return path.join(POLICIES_DIR, `${id}.md`);
}

function interpolate(body: string, values: Record<string, string>): string {
    return body.replace(/\{\{([a-zA-Z0-9]+)\}\}/g, (_match, key: string) => values[key] ?? `[unresolved:${key}]`);
}

export class PolicyCatalogService {
    static async listBuiltInFamilies(): Promise<BuiltInPolicyFamily[]> {
        const documents = await Promise.all(POLICY_IDS.map((id) => this.getBuiltInDocument(id)));
        return documents.map((document) => ({
            id: document.id,
            name: document.name,
            description: document.description,
            version: document.version,
            builtIn: document.builtIn,
            managementState: document.managementState,
            controlPlane: document.controlPlane,
            enforcementPoints: [...document.enforcementPoints],
            rules: [...document.rules],
            filename: document.filename,
            updatedAt: document.updatedAt,
        }));
    }

    static async getBuiltInDocument(id: string): Promise<BuiltInPolicyDocument> {
        const filename = policyPath(id);
        const [markdown, fileStat] = await Promise.all([readFile(filename, 'utf8'), stat(filename)]);
        return parseDocument(id, markdown, fileStat.mtime.toISOString());
    }

    static async updateBuiltInDocument(id: string, markdown: string): Promise<BuiltInPolicyDocument> {
        if (Buffer.byteLength(markdown, 'utf8') > MAX_POLICY_SIZE) {
            throw new Error('Policy document exceeds the 50 KB limit.');
        }
        const filename = policyPath(id);
        const current = await this.getBuiltInDocument(id);
        const incoming = parseDocument(id, markdown, new Date().toISOString());
        const nextMarkdown = incoming.version > current.version
            ? markdown
            : markdown.replace(/^version:\s*\d+$/m, `version: ${current.version + 1}`);
        parseDocument(id, nextMarkdown, new Date().toISOString());
        const temporary = `${filename}.${process.pid}.${Date.now()}.tmp`;
        await writeFile(temporary, nextMarkdown.endsWith('\n') ? nextMarkdown : `${nextMarkdown}\n`, 'utf8');
        await rename(temporary, filename);
        return this.getBuiltInDocument(id);
    }

    static async buildRuntimePrompt(values: Record<string, string>): Promise<string> {
        const documents = await Promise.all(POLICY_IDS.map((id) => this.getBuiltInDocument(id)));
        const rendered = documents.map((document) => [
            `<policy_document id="${document.id}" version="${document.version}" management="${document.managementState}">`,
            interpolate(document.body, values),
            '</policy_document>',
        ].join('\n'));
        return ['<runtime_policy_hub>', ...rendered, '</runtime_policy_hub>'].join('\n\n');
    }
}
