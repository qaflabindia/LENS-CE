/**
 * Thin HTTP client wrapping the Lixedin Exchange REST API.
 * All MCP tools call this — never direct DB access from the MCP server.
 */

const BASE_URL = process.env.LIXEDIN_API_URL ?? 'http://localhost:4001';

async function request<T>(
  method: string,
  path: string,
  body?: unknown,
  token?: string,
): Promise<T> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const res = await fetch(`${BASE_URL}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });

  const json = (await res.json()) as { data?: T; error?: string; message?: string };

  if (!res.ok) {
    throw new Error(json.error ?? json.message ?? `HTTP ${res.status}`);
  }
  return json.data as T;
}

// ── Ingest ─────────────────────────────────────────────────────────────────

export async function ingestHumanProfile(pkg: unknown) {
  return request<{ handle: string; publicUrl: string; trustTier: string; packageId: string }>(
    'POST', '/api/ingest/v1/human-profile', pkg,
  );
}

export async function ingestAgentProfile(pkg: unknown) {
  return request<{ handle: string; publicUrl: string; trustTier: string; packageId: string }>(
    'POST', '/api/ingest/v1/agent-profile', pkg,
  );
}

export async function unpublishProfile(body: {
  packageId: string;
  subjectDid: string;
  reason: string;
  sourceTenantDid: string;
  nonce: string;
  signature: string;
}) {
  return request<{ tombstoned: boolean; handle: string }>(
    'POST', '/api/ingest/v1/unpublish', body,
  );
}

export async function getIngestStatus(input: {
  packageId: string;
  sourceTenantDid: string;
  issuedAt: string;
  nonce: string;
  signature: string;
}) {
  const qs = new URLSearchParams({
    sourceTenantDid: input.sourceTenantDid,
    issuedAt: input.issuedAt,
    nonce: input.nonce,
    signature: input.signature,
  });
  return request<{ packageId: string; status: string; handle?: string; processedAt?: string }>(
    'GET', `/api/ingest/v1/status/${input.packageId}?${qs}`,
  );
}

// ── Public ─────────────────────────────────────────────────────────────────

export async function getProfile(handle: string, type?: string) {
  const typedRoutes: Record<string, string> = {
    COMPANY: 'companies',
    EVENT: 'events',
    HUMAN: 'humans',
    JOB: 'jobs',
    NEWSLETTER: 'newsletters',
    PERSONA: 'agents',
    PROJECT: 'projects',
  };
  const path = type && typedRoutes[type]
    ? `/api/public/${typedRoutes[type]}/${handle}`
    : `/api/public/profiles/${handle}`;
  return request<unknown>('GET', path);
}

export async function searchProfiles(params: {
  query?: string;
  type?: string;
  trust_tier?: string;
  page?: number;
  limit?: number;
}) {
  const qs = new URLSearchParams();
  if (params.query)      qs.set('q', params.query);
  if (params.type)       qs.set('type', params.type);
  if (params.trust_tier) qs.set('trust_tier', params.trust_tier);
  if (params.page)       qs.set('page', String(params.page));
  if (params.limit)      qs.set('limit', String(params.limit));
  return request<unknown>('GET', `/api/public/search?${qs}`);
}

export async function getTrustBadge(handle: string) {
  return request<unknown>('GET', `/api/public/profiles/${handle}/trust-badge`);
}

export async function getProof(dltHash: string) {
  return request<unknown>('GET', `/api/public/proofs/${dltHash}`);
}

// ── Me (owner-authenticated) ───────────────────────────────────────────────

export async function getAnalytics(ownerToken: string, window?: string) {
  const qs = window ? `?window=${window}` : '';
  return request<unknown>('GET', `/api/me/analytics${qs}`, undefined, ownerToken);
}

export async function createContent(ownerToken: string, body: unknown) {
  return request<unknown>('POST', '/api/me/content', body, ownerToken);
}

export async function follow(ownerToken: string, targetHandle: string) {
  return request<unknown>('POST', '/api/me/relationships/follow', { targetHandle }, ownerToken);
}

export async function connect(ownerToken: string, targetHandle: string, note?: string) {
  return request<unknown>('POST', '/api/me/relationships/connect', { targetHandle, note }, ownerToken);
}

// ── LinkedIn (operator account) ────────────────────────────────────────────

export async function linkedIn(method: string, path: string, body?: unknown) {
  const key = process.env.LINKEDIN_CONTROL_KEY;
  if (!key) throw new Error('LINKEDIN_CONTROL_KEY is not set for the MCP server');
  return request<unknown>(method, `/api/linkedin${path}`, body, key);
}
