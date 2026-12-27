/**
 * MCP Server Registry — LENS
 *
 * Stores MCP server configs in Postgres (mcp_server_configs table).
 * Auth headers are vaulted: raw Authorization values are written to the
 * tenant secret vault and replaced with key references before persistence.
 *
 * The in-memory connection pool is intentionally process-local — on pod
 * restart, getClient() reconnects transparently from the DB record.
 *
 * Replaces the legacy filesystem JSON registry
 * (server/skills/mcp-servers/{orgId}/servers.json).
 */

import fs from 'node:fs';
import path from 'node:path';
import prisma from '../../lib/prisma.js';
import { signAccessToken } from '../../lib/jwt.js';
import { TenantSecretVaultService } from '../../services/tenant-secret-vault.service.js';
import { createMcpClient, type McpClient, type McpTool } from './mcp-protocol-client.js';

export const BUILTIN_LENS_SERVER = 'lens';

export function isLensServer(name: string): boolean {
    const lower = (name || '').trim().toLowerCase();
    return lower === BUILTIN_LENS_SERVER || lower === 'default';
}

function resolveLensMcpScriptPath(): string {
    const candidates = [
        path.resolve(process.cwd(), 'scripts/lens-mcp-server.cjs'),
        path.resolve(process.cwd(), 'server/scripts/lens-mcp-server.cjs'),
        path.resolve('/app/scripts/lens-mcp-server.cjs'),
    ];
    for (const p of candidates) {
        if (fs.existsSync(p)) return p;
    }
    return candidates[0];
}

let cachedLensTools: McpDiscoveredTool[] | null = null;
let lensDiscoveryPromise: Promise<McpDiscoveredTool[]> | null = null;

function getBuiltinLensServerRecord(_orgId: string): McpServerRecord {
    const scriptPath = resolveLensMcpScriptPath();
    return {
        config: {
            name: BUILTIN_LENS_SERVER,
            transport: 'stdio',
            command: 'node',
            args: [scriptPath],
            allowedEnvVars: [
                'LENS_BASE_URL',
                'LENS_JWT',
                'LENS_EMAIL',
                'LENS_PASSWORD',
                'LENS_SESSION_KEY',
                'LENS_TENANT_ID',
                'DATABASE_URL',
                'PORT',
                'NODE_ENV',
                'PATH',
            ],
            description: 'LENS Platform Built-in MCP Server (Tasks, Schedules, Users, Holiday Calendars, Workflows)',
        },
        tools: cachedLensTools ?? [],
        serverInfo: { name: 'lens', version: '1.0.0' },
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
    };
}

export async function discoverLensTools(orgId: string): Promise<McpDiscoveredTool[]> {
    if (cachedLensTools && cachedLensTools.length > 0) return cachedLensTools;
    if (lensDiscoveryPromise) return lensDiscoveryPromise;

    lensDiscoveryPromise = (async () => {
        try {
            const client = await getClient(orgId, BUILTIN_LENS_SERVER);
            if (client) {
                const rawTools = await client.listTools();
                cachedLensTools = rawTools.map((t) => ({ ...t, server: BUILTIN_LENS_SERVER }));
                return cachedLensTools;
            }
        } catch (err) {
            console.warn('[MCP] Failed to auto-discover built-in LENS tools:', err);
        } finally {
            lensDiscoveryPromise = null;
        }
        return [];
    })();

    return lensDiscoveryPromise;
}

// ── Types ──────────────────────────────────────────────────────────────────────

export type McpTransport = 'http' | 'sse' | 'stdio';

export interface McpServerConfig {
    name: string;
    transport: McpTransport;
    /** HTTP/SSE: full URL to MCP endpoint */
    url?: string;
    /** stdio: executable path */
    command?: string;
    /** stdio: argv after command */
    args?: string[];
    /** stdio: additional env vars explicitly allowed for the subprocess */
    allowedEnvVars?: string[];
    /**
     * HTTP: extra request headers.
     * Values matching auth patterns are vaulted on save — do not store raw secrets here.
     * On read, headers are resolved back from the vault transparently.
     */
    headers?: Record<string, string>;
    description?: string;
}

export interface McpDiscoveredTool extends McpTool {
    server: string;
}

export interface McpServerRecord {
    config: McpServerConfig;
    tools: McpDiscoveredTool[];
    serverInfo?: { name: string; version?: string };
    lastConnectedAt?: string;
    createdAt: string;
    updatedAt: string;
}

// ── Vault key helpers ──────────────────────────────────────────────────────────

const AUTH_HEADER_PATTERN = /auth|token|bearer|key|secret|credential/i;

function vaultKeyFor(serverName: string, headerKey: string): string {
    return `MCP_${serverName.toUpperCase().replace(/[^A-Z0-9]/g, '_')}_${headerKey.toUpperCase().replace(/[^A-Z0-9]/g, '_')}`;
}

async function storeVaultedHeaders(
    orgId: string,
    serverName: string,
    headers: Record<string, string>,
): Promise<Record<string, string>> {
    const vault = new TenantSecretVaultService();
    const vaulted: Record<string, string> = {};
    for (const [key, value] of Object.entries(headers)) {
        if (AUTH_HEADER_PATTERN.test(key)) {
            const ref = vaultKeyFor(serverName, key);
            await vault.upsertSecret(orgId, ref, value);
            vaulted[key] = ref;  // store vault key reference, not the secret value
        } else {
            vaulted[key] = value;  // non-auth header stored as-is
        }
    }
    return vaulted;
}

async function resolveVaultedHeaders(
    orgId: string,
    vaultedHeaders: Record<string, string>,
): Promise<Record<string, string>> {
    const vault = new TenantSecretVaultService();
    const resolved: Record<string, string> = {};
    for (const [key, ref] of Object.entries(vaultedHeaders)) {
        if (AUTH_HEADER_PATTERN.test(key)) {
            const secret = await vault.resolveSecret(orgId, ref);
            if (secret) resolved[key] = secret.value;
        } else {
            resolved[key] = ref;
        }
    }
    return resolved;
}

// ── In-memory connection pool ──────────────────────────────────────────────────

const pool = new Map<string, McpClient>();

function poolKey(orgId: string, serverName: string) {
    return `${orgId}::${serverName}`;
}

async function closePoolEntry(key: string): Promise<void> {
    const existing = pool.get(key);
    if (existing) {
        pool.delete(key);
        await existing.close().catch(() => {});
    }
}

// ── DB helpers ─────────────────────────────────────────────────────────────────

type DbRow = {
    name: string;
    transport: string;
    url: string | null;
    command: string | null;
    args: unknown;
    allowedEnvVars: unknown;
    vaultedHeaders: unknown;
    description: string | null;
    tools: unknown;
    serverInfo: unknown;
    lastConnectedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
};

function rowToRecord(row: DbRow): McpServerRecord & { _vaultedHeaders: Record<string, string> } {
    return {
        config: {
            name: row.name,
            transport: row.transport as McpTransport,
            url: row.url ?? undefined,
            command: row.command ?? undefined,
            args: (row.args as string[] | null) ?? undefined,
            allowedEnvVars: (row.allowedEnvVars as string[] | null) ?? undefined,
        },
        tools: (row.tools as McpDiscoveredTool[] | null) ?? [],
        serverInfo: (row.serverInfo as McpServerRecord['serverInfo'] | null) ?? undefined,
        lastConnectedAt: row.lastConnectedAt?.toISOString(),
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
        _vaultedHeaders: (row.vaultedHeaders as Record<string, string> | null) ?? {},
    };
}

// ── Public API ─────────────────────────────────────────────────────────────────

export async function listRegisteredServers(orgId: string): Promise<McpServerRecord[]> {
    const rows = await prisma.mcpServerConfig.findMany({
        where: { orgId },
        orderBy: { createdAt: 'asc' },
    });
    const records: McpServerRecord[] = rows.map(rowToRecord);
    const hasLens = records.some((r) => isLensServer(r.config.name));
    if (!hasLens) {
        records.unshift(getBuiltinLensServerRecord(orgId));
    }
    return records;
}

export async function getServerRecord(orgId: string, name: string): Promise<McpServerRecord | null> {
    const row = await prisma.mcpServerConfig.findFirst({ where: { orgId, name } });
    if (row) return rowToRecord(row);
    if (isLensServer(name)) {
        return getBuiltinLensServerRecord(orgId);
    }
    return null;
}

/**
 * Connect to an MCP server: initialize the session, discover tools,
 * persist to DB (vaulting auth headers), and cache the live client.
 */
export async function connectAndRegister(
    orgId: string,
    config: McpServerConfig,
): Promise<McpServerRecord> {
    const key = poolKey(orgId, config.name);

    // Vault auth headers before persisting
    const rawHeaders = config.headers ?? {};
    const storedHeaders = Object.keys(rawHeaders).length > 0
        ? await storeVaultedHeaders(orgId, config.name, rawHeaders)
        : {};

    // Resolve headers back to live values for the active connection
    const liveHeaders = await resolveVaultedHeaders(orgId, storedHeaders);

    const client = createMcpClient({
        transport: config.transport,
        url: config.url,
        command: config.command,
        args: config.args,
        allowedEnvVars: config.allowedEnvVars,
        headers: liveHeaders,
    });

    const serverInfo = await client.initialize();
    const rawTools = await client.listTools();
    const tools: McpDiscoveredTool[] = rawTools.map(t => ({ ...t, server: config.name }));

    // Prisma requires explicit casts for Json columns when assigning typed objects/arrays.
    const toolsJson = tools as unknown as Parameters<typeof prisma.mcpServerConfig.upsert>[0]['create']['tools'];
    const serverInfoJson = (serverInfo ?? null) as unknown as Parameters<typeof prisma.mcpServerConfig.upsert>[0]['create']['serverInfo'];
    const argsJson = (config.args ?? null) as unknown as Parameters<typeof prisma.mcpServerConfig.upsert>[0]['create']['args'];
    const allowedEnvVarsJson = (config.allowedEnvVars ?? null) as unknown as Parameters<typeof prisma.mcpServerConfig.upsert>[0]['create']['allowedEnvVars'];

    const now = new Date();
    const row = await prisma.mcpServerConfig.upsert({
        where: { orgId_name: { orgId, name: config.name } },
        create: {
            orgId,
            name: config.name,
            transport: config.transport,
            url: config.url ?? null,
            command: config.command ?? null,
            args: argsJson,
            allowedEnvVars: allowedEnvVarsJson,
            vaultedHeaders: storedHeaders,
            description: config.description ?? null,
            tools: toolsJson,
            serverInfo: serverInfoJson,
            lastConnectedAt: now,
        },
        update: {
            transport: config.transport,
            url: config.url ?? null,
            command: config.command ?? null,
            args: argsJson,
            allowedEnvVars: allowedEnvVarsJson,
            vaultedHeaders: storedHeaders,
            description: config.description ?? null,
            tools: toolsJson,
            serverInfo: serverInfoJson,
            lastConnectedAt: now,
        },
    });

    // Replace pool entry — close old client first to avoid leaking stdio processes
    await closePoolEntry(key);
    pool.set(key, client);

    return rowToRecord(row);
}

/**
 * Return a live, initialized MCP client. Re-uses pool if warm; reconnects from DB or spawns built-in.
 */
export async function getClient(orgId: string, serverName: string): Promise<McpClient | null> {
    const isLens = isLensServer(serverName);
    const effectiveName = isLens ? BUILTIN_LENS_SERVER : serverName;
    const key = poolKey(orgId, effectiveName);
    if (pool.has(key)) return pool.get(key)!;

    if (isLens) {
        const builtinRecord = getBuiltinLensServerRecord(orgId);
        let jwtToken = process.env.LENS_JWT;
        if (!jwtToken) {
            try {
                const user = await prisma.user.findFirst({
                    where: { orgId, isActive: true },
                    orderBy: [{ role: 'asc' }],
                });
                if (user) {
                    jwtToken = signAccessToken({
                        userId: user.id,
                        orgId: user.orgId,
                        email: user.email,
                        role: user.role,
                    });
                }
            } catch {
                // DB or JWT_SECRET unavailable
            }
        }

        const baseUrl = (process.env.LENS_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/+$/, '');
        const client = createMcpClient({
            transport: 'stdio',
            command: builtinRecord.config.command || 'node',
            args: builtinRecord.config.args,
            allowedEnvVars: builtinRecord.config.allowedEnvVars,
            env: {
                LENS_BASE_URL: baseUrl,
                LENS_TENANT_ID: orgId,
                ...(jwtToken ? { LENS_JWT: jwtToken } : {}),
            },
        });

        await client.initialize();
        pool.set(key, client);
        return client;
    }

    const row = await prisma.mcpServerConfig.findFirst({ where: { orgId, name: serverName } });
    if (!row) return null;

    const vaultedHeaders = (row.vaultedHeaders as Record<string, string> | null) ?? {};
    const liveHeaders = await resolveVaultedHeaders(orgId, vaultedHeaders);

    const client = createMcpClient({
        transport: row.transport as McpTransport,
        url: row.url ?? undefined,
        command: row.command ?? undefined,
        args: (row.args as string[] | null) ?? undefined,
        allowedEnvVars: (row.allowedEnvVars as string[] | null) ?? undefined,
        headers: liveHeaders,
    });

    await client.initialize();
    pool.set(key, client);
    return client;
}

/** All tools across registered servers. Uses DB-cached manifests + built-in LENS tools. */
export async function listAllTools(orgId: string, serverFilter?: string): Promise<McpDiscoveredTool[]> {
    const where = serverFilter ? { orgId, name: serverFilter } : { orgId };
    const rows = await prisma.mcpServerConfig.findMany({ where });
    const dbTools = rows.flatMap(r => (r.tools as McpDiscoveredTool[] | null) ?? []);

    if (!serverFilter || isLensServer(serverFilter)) {
        const lensTools = await discoverLensTools(orgId);
        const existingNames = new Set(dbTools.map((t) => t.name));
        const filteredLensTools = lensTools.filter((t) => !existingNames.has(t.name));
        return [...filteredLensTools, ...dbTools];
    }

    return dbTools;
}

/** Find which server owns a given tool name. */
export async function resolveToolServer(orgId: string, toolName: string): Promise<string | null> {
    if (toolName.startsWith('lens.') || toolName.startsWith('lens_')) {
        return BUILTIN_LENS_SERVER;
    }
    const tools = await listAllTools(orgId);
    return tools.find(t => t.name === toolName)?.server ?? null;
}

/**
 * Remove a server from the registry and pool.
 * Closes any live stdio process held in the pool before deletion.
 */
export async function removeServer(orgId: string, name: string): Promise<boolean> {
    if (isLensServer(name)) return false;
    const row = await prisma.mcpServerConfig.findFirst({ where: { orgId, name } });
    if (!row) return false;
    await closePoolEntry(poolKey(orgId, name));
    await prisma.mcpServerConfig.delete({ where: { id: row.id } });
    return true;
}
