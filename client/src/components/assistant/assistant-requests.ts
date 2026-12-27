import type { RagasEvaluation, SkillProposal } from './assistant-types';
import { useAuthStore } from '../../store/authStore';
import { API_ORIGIN, fetchWithTokenRefresh } from './assistant-constants';

type Headers = Record<string, string>;

export function tenantHeaders(): Headers {
    const { token, activeOrgId, user } = useAuthStore.getState();
    const headers: Headers = { Authorization: `Bearer ${token}` };
    const tenantId = activeOrgId || user?.orgId;
    if (tenantId) headers['X-LENS-Tenant-Id'] = tenantId;
    return headers;
}

const jsonHeaders = (headers: Headers) => ({ ...headers, 'Content-Type': 'application/json' });

export async function requestSkillEvolution(
    skillName: string,
    headers: Headers,
): Promise<{ content: string; proposals: SkillProposal[] }> {
    const resp = await fetch(`${API_ORIGIN}/api/workflow-design/evolve`, {
        method: 'POST',
        headers: jsonHeaders(headers),
        body: JSON.stringify({ skillName }),
    });
    const data = await resp.json() as {
        summary?: string; error?: string; message?: string;
        proposals?: SkillProposal[]; skillName?: string; mode?: string;
    };
    return {
        content: resp.ok
            ? `**GEPA Evolution — \`${skillName}\`**\n\n${data.summary ?? JSON.stringify(data, null, 2)}`
            : `Evolution failed: ${data.error ?? data.message ?? 'Unknown error'}`,
        proposals: resp.ok ? (data.proposals ?? []) : [],
    };
}

export async function requestResponseScore(
    payload: { question: string; answer: string; contexts: string[]; model: string; taskId?: string },
    headers: Headers,
): Promise<RagasEvaluation> {
    const response = await fetchWithTokenRefresh(`${API_ORIGIN}/api/workflow-design/response-score`, {
        method: 'POST',
        headers: jsonHeaders(headers),
        body: JSON.stringify(payload),
    });
    const body = await response.json() as { data?: RagasEvaluation; error?: string; message?: string };
    if (!response.ok || !body.data) {
        throw new Error(body.message ?? body.error ?? `HTTP ${response.status}`);
    }
    return body.data;
}

export function clearStoredConversation(taskId: string | null, mode: 'workflow' | 'agent', headers: Headers): void {
    fetch(`${API_ORIGIN}/api/workflow-design/conversation`, {
        method: 'PUT',
        headers: jsonHeaders(headers),
        body: JSON.stringify({ taskId, mode, messages: [] }),
    }).catch(() => {});
}

export async function postChat(
    mode: 'workflow' | 'agent',
    body: Record<string, unknown>,
    headers: Headers,
    signal: AbortSignal,
): Promise<Response> {
    return fetchWithTokenRefresh(
        `${API_ORIGIN}${mode === 'agent' ? '/api/workflow-design/agent-chat' : '/api/workflow-design/chat'}`,
        { method: 'POST', headers: jsonHeaders(headers), body: JSON.stringify(body), signal },
    );
}

export async function errorMessageFrom(resp: Response): Promise<string> {
    const errorBody = await resp.json().catch(() => ({})) as { message?: string; error?: string };
    return errorBody.message || errorBody.error || `HTTP ${resp.status}`;
}
