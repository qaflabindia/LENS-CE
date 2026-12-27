/**
 * HonchoMemoryProvider
 *
 * Honcho by Plastic Labs — user-aware memory with dialectical reasoning.
 * https://docs.honcho.dev
 *
 * Data model mapped to LENS:
 *   App     → one per LENS deployment (name = "lens")
 *   User    → one per org (external_id = orgId)
 *   Session → one long-lived session per org (name = "agent-memory")
 *   Messages → each extracted learning stored as an assistant message
 *
 * Prefetch uses Honcho's /chat endpoint which synthesises relevant context
 * from the session's message history given a query string.
 */

import type { MemoryProvider, MemoryContext, MemoryEntry } from '../types.js';
import { buildSessionDigest } from '../extraction.service.js';

const DEFAULT_BASE_URL = 'https://demo.honcho.dev';
const APP_NAME = 'lens';

export class HonchoMemoryProvider implements MemoryProvider {
    private readonly base: string;
    private readonly apiKey: string;
    private readonly configuredAppId?: string;

    constructor(config: Record<string, string>) {
        this.apiKey = config.apiKey ?? '';
        this.configuredAppId = config.appId;
        this.base = (config.baseUrl ?? DEFAULT_BASE_URL).replace(/\/$/, '');
    }

    private get headers() {
        return {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${this.apiKey}`,
        };
    }

    private async fetch<T>(path: string, init?: RequestInit): Promise<T> {
        const res = await fetch(`${this.base}${path}`, {
            ...init,
            headers: { ...this.headers, ...(init?.headers ?? {}) },
        });
        if (!res.ok) {
            const body = await res.text().catch(() => '');
            throw new Error(`Honcho ${init?.method ?? 'GET'} ${path} → ${res.status}: ${body}`);
        }
        return res.json() as Promise<T>;
    }

    // ── App / User / Session bootstrap ───────────────────────────────────────

    private async getOrCreateApp(): Promise<string> {
        if (this.configuredAppId) return this.configuredAppId;

        // Try to find existing app by name
        const list = await this.fetch<{ items: { id: string; name: string }[] }>('/v1/apps?name=' + encodeURIComponent(APP_NAME));
        const existing = list.items.find((a) => a.name === APP_NAME);
        if (existing) return existing.id;

        const created = await this.fetch<{ id: string }>('/v1/apps', {
            method: 'POST',
            body: JSON.stringify({ name: APP_NAME }),
        });
        return created.id;
    }

    private async getOrCreateUser(appId: string, orgId: string): Promise<string> {
        const list = await this.fetch<{ items: { id: string; name: string }[] }>(
            `/v1/apps/${appId}/users?name=${encodeURIComponent(orgId)}`,
        );
        const existing = list.items.find((u) => u.name === orgId);
        if (existing) return existing.id;

        const created = await this.fetch<{ id: string }>(`/v1/apps/${appId}/users`, {
            method: 'POST',
            body: JSON.stringify({ name: orgId }),
        });
        return created.id;
    }

    private async getOrCreateSession(appId: string, userId: string): Promise<string> {
        const list = await this.fetch<{ items: { id: string; h_metadata?: Record<string, unknown> }[] }>(
            `/v1/apps/${appId}/users/${userId}/sessions?reverse=false`,
        );
        const existing = list.items.find(
            (s) => (s.h_metadata as any)?.lens_session === 'agent-memory',
        );
        if (existing) return existing.id;

        const created = await this.fetch<{ id: string }>(
            `/v1/apps/${appId}/users/${userId}/sessions`,
            {
                method: 'POST',
                body: JSON.stringify({ h_metadata: { lens_session: 'agent-memory' } }),
            },
        );
        return created.id;
    }

    private async bootstrap(orgId: string): Promise<{ appId: string; userId: string; sessionId: string }> {
        const appId = await this.getOrCreateApp();
        const userId = await this.getOrCreateUser(appId, orgId);
        const sessionId = await this.getOrCreateSession(appId, userId);
        return { appId, userId, sessionId };
    }

    // ── MemoryProvider interface ──────────────────────────────────────────────

    async prefetch(context: MemoryContext): Promise<MemoryEntry[]> {
        if (!this.apiKey) return [];

        const query = [context.taskDescription ?? '', `org memory for ${context.orgId}`]
            .filter(Boolean)
            .join(' ');

        try {
            const { appId, userId, sessionId } = await this.bootstrap(context.orgId);

            const response = await this.fetch<{ content: string }>(
                `/v1/apps/${appId}/users/${userId}/sessions/${sessionId}/chat`,
                {
                    method: 'POST',
                    body: JSON.stringify({ queries: [query] }),
                },
            );

            if (!response.content?.trim()) return [];

            // Honcho returns synthesised prose — wrap as a single SEMANTIC entry
            return [{
                id: 'honcho-context',
                type: 'SEMANTIC',
                content: response.content.trim(),
                confidence: 0.9,
            }];
        } catch (err) {
            console.warn('[Memory:Honcho] prefetch failed:', err);
            return [];
        }
    }

    async onSessionEnd(sessionId: string, context: MemoryContext): Promise<void> {
        if (!this.apiKey) return;

        try {
            const digest = await buildSessionDigest(sessionId);
            if (!digest) return;

            const { appId, userId, sessionId: hSessionId } = await this.bootstrap(context.orgId);

            // Store the raw digest as an assistant message so Honcho can reason over it
            await this.fetch(`/v1/apps/${appId}/users/${userId}/sessions/${hSessionId}/messages`, {
                method: 'POST',
                body: JSON.stringify({ is_user: false, content: digest }),
            });
        } catch (err) {
            console.warn('[Memory:Honcho] onSessionEnd failed:', err);
        }
    }
}
