/**
 * MCP Protocol Client — LENS implementation
 *
 * Implements the Model Context Protocol (2024-11-05 / Streamable HTTP 2025-03-26)
 * for both HTTP and stdio transports.
 *
 * Claude Code reference architecture:
 *   - HTTP transport: POST to a single endpoint, JSON-RPC over HTTP
 *   - stdio transport: spawn subprocess, JSON-RPC over stdin/stdout
 *   - Server sends `Mcp-Session-Id` header on initialize → include in all calls
 *   - tools/list → discover capabilities
 *   - tools/call → invoke a tool
 *
 * No external SDK required — the MCP protocol is a thin JSON-RPC layer.
 */

import { spawn, type ChildProcess } from 'child_process';
import { buildSafeEnv } from '../capabilities/handlers/shared-paths.js';

const PROTOCOL_VERSION = '2024-11-05';
const FETCH_TIMEOUT_MS = 15_000;

// ── JSON-RPC wire types ────────────────────────────────────────────────────────

export interface McpTool {
    name: string;
    description?: string;
    inputSchema: {
        type: 'object';
        properties?: Record<string, unknown>;
        required?: string[];
        [key: string]: unknown;
    };
}

export interface McpServerInfo {
    name: string;
    version?: string;
}

export interface McpCallResult {
    content: Array<{ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string } | { type: 'resource'; resource: unknown }>;
    isError?: boolean;
}

interface JsonRpcRequest {
    jsonrpc: '2.0';
    id: number;
    method: string;
    params?: unknown;
}

interface JsonRpcResponse<T = unknown> {
    jsonrpc: '2.0';
    id: number;
    result?: T;
    error?: { code: number; message: string; data?: unknown };
}

// ── HTTP transport ─────────────────────────────────────────────────────────────

export class McpHttpClient {
    private sessionId: string | null = null;
    private nextId = 1;

    constructor(
        private readonly baseUrl: string,
        private readonly headers: Record<string, string> = {},
    ) {}

    private async send<T>(method: string, params?: unknown): Promise<T> {
        const body: JsonRpcRequest = {
            jsonrpc: '2.0',
            id: this.nextId++,
            method,
            ...(params !== undefined ? { params } : {}),
        };

        const reqHeaders: Record<string, string> = {
            'Content-Type': 'application/json',
            Accept: 'application/json, text/event-stream',
            'User-Agent': 'LENS-MCP-Client/1.0',
            ...this.headers,
        };
        if (this.sessionId) {
            reqHeaders['Mcp-Session-Id'] = this.sessionId;
        }

        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

        let resp: Response;
        try {
            resp = await fetch(this.baseUrl, {
                method: 'POST',
                headers: reqHeaders,
                body: JSON.stringify(body),
                signal: controller.signal,
            });
        } catch (err: unknown) {
            clearTimeout(timeout);
            const msg = err instanceof Error ? err.message : String(err);
            throw new Error(`MCP HTTP fetch failed: ${msg}`);
        }
        clearTimeout(timeout);

        // Capture session ID from server
        const sid = resp.headers.get('Mcp-Session-Id');
        if (sid) this.sessionId = sid;

        if (!resp.ok) {
            const text = await resp.text().catch(() => '');
            throw new Error(`MCP server returned HTTP ${resp.status}: ${text.slice(0, 300)}`);
        }

        const contentType = resp.headers.get('content-type') ?? '';

        // Handle SSE stream — read first data event, ignore rest
        if (contentType.includes('text/event-stream')) {
            const text = await resp.text();
            const dataLines = text.split('\n').filter((l) => l.startsWith('data:'));
            if (dataLines.length === 0) throw new Error('Empty SSE response from MCP server');
            for (const dataLine of dataLines) {
                const json = JSON.parse(dataLine.slice(5).trim()) as JsonRpcResponse<T>;
                if (json.id !== body.id) continue;
                if (json.error) throw new Error(`MCP error ${json.error.code}: ${json.error.message}`);
                return json.result as T;
            }
            throw new Error(`No JSON-RPC response for request id ${body.id} in SSE stream`);
        }

        const json = await resp.json() as JsonRpcResponse<T>;
        if (json.error) throw new Error(`MCP error ${json.error.code}: ${json.error.message}`);
        return json.result as T;
    }

    async initialize(): Promise<McpServerInfo> {
        const result = await this.send<{ serverInfo: McpServerInfo }>('initialize', {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            clientInfo: { name: 'LENS', version: '1.0' },
        });
        // Send initialized notification (fire-and-forget — no response expected)
        this.send('notifications/initialized').catch(() => {});
        return result.serverInfo ?? { name: 'unknown' };
    }

    async listTools(): Promise<McpTool[]> {
        const result = await this.send<{ tools: McpTool[] }>('tools/list', {});
        return result.tools ?? [];
    }

    async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
        return this.send<McpCallResult>('tools/call', { name, arguments: args });
    }

    async close(): Promise<void> {
        // HTTP is stateless; nothing to clean up beyond any in-flight requests
    }
}

// ── stdio transport ────────────────────────────────────────────────────────────

export class McpStdioClient {
    private proc: ChildProcess | null = null;
    private nextId = 1;
    private pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>();
    private buf = '';

    constructor(
        private readonly command: string,
        private readonly args: string[] = [],
        /** Explicit env var names from process.env to pass through to the subprocess. */
        private readonly allowedEnvVars: string[] = [],
        private readonly env: Record<string, string> = {},
    ) {}

    private ensureProcess() {
        if (this.proc) return;

        // Build a clean env: only the OS-safe base vars plus operator-specified extras.
        const extras: Record<string, string> = { ...this.env };
        for (const key of this.allowedEnvVars) {
            if (process.env[key] !== undefined) extras[key] = process.env[key]!;
        }

        this.proc = spawn(this.command, this.args, {
            env: buildSafeEnv(undefined, extras),
            stdio: ['pipe', 'pipe', 'inherit'],
        });

        this.proc.stdout!.on('data', (chunk: Buffer) => {
            this.buf += chunk.toString('utf-8');
            let nl: number;
            while ((nl = this.buf.indexOf('\n')) !== -1) {
                const line = this.buf.slice(0, nl).trim();
                this.buf = this.buf.slice(nl + 1);
                if (!line) continue;
                try {
                    const msg = JSON.parse(line) as JsonRpcResponse;
                    const handler = this.pending.get(msg.id);
                    if (!handler) continue;
                    this.pending.delete(msg.id);
                    if (msg.error) {
                        handler.reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
                    } else {
                        handler.resolve(msg.result);
                    }
                } catch { /* malformed line, skip */ }
            }
        });

        this.proc.on('exit', () => {
            this.proc = null;
            for (const [, handler] of this.pending) {
                handler.reject(new Error('MCP stdio process exited unexpectedly'));
            }
            this.pending.clear();
        });
    }

    private send<T>(method: string, params?: unknown): Promise<T> {
        this.ensureProcess();
        const id = this.nextId++;
        const body: JsonRpcRequest = { jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) };

        return new Promise<T>((resolve, reject) => {
            this.pending.set(id, {
                resolve: (v) => resolve(v as T),
                reject,
            });

            const timeout = setTimeout(() => {
                this.pending.delete(id);
                reject(new Error(`MCP stdio call timed out: ${method}`));
            }, FETCH_TIMEOUT_MS);

            this.pending.get(id)!.reject = (e) => { clearTimeout(timeout); reject(e); };
            this.pending.get(id)!.resolve = (v) => { clearTimeout(timeout); resolve(v as T); };

            this.proc!.stdin!.write(JSON.stringify(body) + '\n');
        });
    }

    async initialize(): Promise<McpServerInfo> {
        const result = await this.send<{ serverInfo: McpServerInfo }>('initialize', {
            protocolVersion: PROTOCOL_VERSION,
            capabilities: { tools: {} },
            clientInfo: { name: 'LENS', version: '1.0' },
        });
        this.send('notifications/initialized').catch(() => {});
        return result.serverInfo ?? { name: 'unknown' };
    }

    async listTools(): Promise<McpTool[]> {
        const result = await this.send<{ tools: McpTool[] }>('tools/list', {});
        return result.tools ?? [];
    }

    async callTool(name: string, args: Record<string, unknown>): Promise<McpCallResult> {
        return this.send<McpCallResult>('tools/call', { name, arguments: args });
    }

    async close(): Promise<void> {
        if (!this.proc) return;
        const proc = this.proc;
        this.proc = null;
        for (const [, handler] of this.pending) {
            handler.reject(new Error('MCP stdio client closed'));
        }
        this.pending.clear();
        proc.kill('SIGTERM');
        // Give it 2s to exit gracefully before SIGKILL
        await new Promise<void>((resolve) => {
            const timeout = setTimeout(() => { proc.kill('SIGKILL'); resolve(); }, 2000);
            proc.once('exit', () => { clearTimeout(timeout); resolve(); });
        });
    }

    /** @deprecated Use close() */
    destroy() {
        this.close().catch(() => {});
    }
}

// ── Factory ────────────────────────────────────────────────────────────────────

export type McpClient = McpHttpClient | McpStdioClient;

export function createMcpClient(config: {
    transport: 'http' | 'sse' | 'stdio';
    url?: string;
    command?: string;
    args?: string[];
    /** Explicit env var names from process.env to forward to the stdio subprocess. */
    allowedEnvVars?: string[];
    headers?: Record<string, string>;
    env?: Record<string, string>;
}): McpClient {
    if (config.transport === 'stdio') {
        if (!config.command) throw new Error('stdio transport requires a command');
        return new McpStdioClient(config.command, config.args ?? [], config.allowedEnvVars ?? [], config.env ?? {});
    }
    if (!config.url) throw new Error(`${config.transport} transport requires a url`);
    return new McpHttpClient(config.url, config.headers ?? {});
}

// ── Result text extractor ──────────────────────────────────────────────────────

export function extractResultText(result: McpCallResult): string {
    return result.content
        .map((c) => {
            if (c.type === 'text') return c.text;
            if (c.type === 'image') return `[image: ${c.mimeType}]`;
            return '[resource]';
        })
        .join('\n');
}
