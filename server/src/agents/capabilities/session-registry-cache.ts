/**
 * SessionRegistryCache
 *
 * In-process cache for registry discovery results (files, skills, capabilities)
 * keyed by orgId:sessionKey. Prevents large JSON payloads from being re-fetched
 * and re-injected into the conversation on repeat calls within the same session.
 *
 * TTL: 15 minutes — long enough for a full multi-turn session, short enough to
 * pick up new file uploads or skill deployments if the user explicitly re-runs
 * discovery with force: true.
 */

const TTL_MS = 15 * 60 * 1000;

export interface FilesSnapshot {
    files: { name: string; sizeKb: number }[];
    count: number;
    folder: string;
    cachedAt: number;
}

export interface SkillsSnapshot {
    skills: { name: string; description: string; version?: string; category?: string; tags?: string[] }[];
    count: number;
    cachedAt: number;
}

export interface CapabilitiesSnapshot {
    availableCount: number;
    unavailableCount: number;
    toolsets: string[];
    /**
     * Names of the available capabilities. The tool-call loop unlocks execution
     * tools from this list, so a cache hit must carry it — omitting it leaves the
     * agent permanently locked to the routing capabilities.
     */
    available: { name: string; toolset: string }[];
    cachedAt: number;
}

interface SessionEntry {
    files?: FilesSnapshot;
    skills?: SkillsSnapshot;
    capabilities?: CapabilitiesSnapshot;
}

const store = new Map<string, SessionEntry>();

function storeKey(orgId: string, sessionKey: string): string {
    return `${orgId}:${sessionKey}`;
}

function getEntry(orgId: string, sessionKey: string): SessionEntry {
    const k = storeKey(orgId, sessionKey);
    let entry = store.get(k);
    if (!entry) {
        entry = {};
        store.set(k, entry);
    }
    return entry;
}

function isFresh(cachedAt: number): boolean {
    return Date.now() - cachedAt < TTL_MS;
}

// ── Files ─────────────────────────────────────────────────────────────────────

export function getCachedFiles(orgId: string, sessionKey: string): FilesSnapshot | null {
    const snap = getEntry(orgId, sessionKey).files;
    return snap && isFresh(snap.cachedAt) ? snap : null;
}

export function setCachedFiles(orgId: string, sessionKey: string, snapshot: Omit<FilesSnapshot, 'cachedAt'>): void {
    getEntry(orgId, sessionKey).files = { ...snapshot, cachedAt: Date.now() };
}

// ── Skills ────────────────────────────────────────────────────────────────────

export function getCachedSkills(orgId: string, sessionKey: string): SkillsSnapshot | null {
    const snap = getEntry(orgId, sessionKey).skills;
    return snap && isFresh(snap.cachedAt) ? snap : null;
}

export function setCachedSkills(orgId: string, sessionKey: string, snapshot: Omit<SkillsSnapshot, 'cachedAt'>): void {
    getEntry(orgId, sessionKey).skills = { ...snapshot, cachedAt: Date.now() };
}

// ── Capabilities ──────────────────────────────────────────────────────────────

export function getCachedCapabilities(orgId: string, sessionKey: string): CapabilitiesSnapshot | null {
    const snap = getEntry(orgId, sessionKey).capabilities;
    return snap && isFresh(snap.cachedAt) ? snap : null;
}

export function setCachedCapabilities(
    orgId: string,
    sessionKey: string,
    snapshot: Omit<CapabilitiesSnapshot, 'cachedAt'>,
): void {
    getEntry(orgId, sessionKey).capabilities = { ...snapshot, cachedAt: Date.now() };
}

// ── Eviction ──────────────────────────────────────────────────────────────────

export function evictSession(orgId: string, sessionKey: string): void {
    store.delete(storeKey(orgId, sessionKey));
}
