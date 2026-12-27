import { useAuthStore } from '../../store/authStore';
import type { ChatMessage, ChatTurn } from './assistant-types';

export const API_ORIGIN = (import.meta.env.VITE_API_URL || 'http://localhost:3000').replace(/\/+$/, '');

export async function fetchWithTokenRefresh(
    url: string,
    options: RequestInit,
    retried = false,
): Promise<Response> {
    const resp = await fetch(url, options);
    if (resp.status !== 401 || retried) return resp;

    const refreshToken = localStorage.getItem('refreshToken');
    if (!refreshToken) return resp;

    try {
        const refreshResp = await fetch(`${API_ORIGIN}/api/auth/refresh`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ refreshToken }),
        });
        if (!refreshResp.ok) return resp;

        const { data } = await refreshResp.json() as { data?: { accessToken?: string } };
        const newToken = data?.accessToken;
        if (!newToken) return resp;

        const { user } = useAuthStore.getState();
        if (user) useAuthStore.getState().setAuth(user, newToken);

        const retryOptions: RequestInit = {
            ...options,
            headers: { ...(options.headers as Record<string, string>), Authorization: `Bearer ${newToken}` },
        };
        return fetchWithTokenRefresh(url, retryOptions, true);
    } catch {
        return resp;
    }
}

export const TOOL_LABELS: Record<string, string> = {
    list_shared_files:    'Checking uploaded files',
    read_shared_file:     'Reading file',
    validate_file:        'Validating file',
    generate_report:      'Generating report',
    skills_list:          'Loading skill catalog',
    skill_view:           'Reading skill',
    discover_capabilities:'Checking available tools',
    query_tasks:          'Querying tasks',
    claim_task:           'Claiming task',
    submit_task:          'Submitting task',
    hold_task:            'Placing task on hold',
    web_fetch:            'Fetching web page',
    web_search:           'Searching the web',
    code_run_script:      'Running script',
    code_write_file:      'Writing file',
    code_read_file:       'Reading code file',
    code_list_directory:  'Listing directory',
    call_mcp_tool:        'Calling MCP tool',
    list_mcp_tools:       'Listing MCP tools',
    session_search:       'Searching sessions',
    analyze_task_context: 'Analysing task context',
    delegate_steps:       'Delegating steps',
    environment_setup:    'Setting up environment',
};

export function toolLabel(toolName?: string): string {
    if (!toolName) return 'Thinking';
    return TOOL_LABELS[toolName] ?? toolName.replace(/_/g, ' ');
}

export function stableSerialize(value: unknown): string {
    if (value === null || typeof value !== 'object') return JSON.stringify(value);
    if (Array.isArray(value)) return `[${value.map(stableSerialize).join(',')}]`;
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record).sort().map((key) => `${JSON.stringify(key)}:${stableSerialize(record[key])}`).join(',')}}`;
}

export function activityFingerprint(message: ChatMessage): string {
    if (message.role !== 'tool') return message.id;
    return [
        message.toolName ?? 'tool',
        stableSerialize(message.toolInput ?? {}),
    ].join(':');
}

export const MODEL_CATALOG: Record<string, { label: string; models: Array<{ id: string; desc: string }> }> = {
    anthropic: {
        label: 'Anthropic',
        models: [
            { id: 'claude-opus-5', desc: 'Latest' },
            { id: 'claude-sonnet-5', desc: 'Sonnet 5' },
            { id: 'claude-fable-5', desc: 'Fable 5' },
            { id: 'claude-opus-4-8', desc: 'Opus 4.8' },
            { id: 'claude-opus-4-7', desc: 'Opus 4.7' },
            { id: 'claude-sonnet-4-6', desc: 'Sonnet 4.6' },
            { id: 'claude-opus-4-6', desc: 'Opus 4.6' },
            { id: 'claude-opus-4-5-20251101', desc: 'Opus 4.5' },
            { id: 'claude-haiku-4-5-20251001', desc: 'Haiku 4.5' },
            { id: 'claude-sonnet-4-5-20250929', desc: 'Sonnet 4.5' },
            { id: 'claude-opus-4-1-20250805', desc: 'Deprecated' },
        ],
    },
    openai: {
        label: 'OpenAI',
        models: [
            { id: 'gpt-4o', desc: 'Flagship' },
            { id: 'gpt-4o-mini', desc: 'Fast & cheap' },
            { id: 'gpt-4-turbo', desc: 'Turbo' },
        ],
    },
    'google-ai': {
        label: 'Google AI',
        models: [
            { id: 'gemini-2.0-flash-exp', desc: 'Flash 2.0' },
            { id: 'gemini-1.5-pro', desc: 'Pro' },
            { id: 'gemini-1.5-flash', desc: 'Flash' },
        ],
    },
    openrouter: {
        label: 'OpenRouter',
        models: [
            { id: 'openai/gpt-4o', desc: 'GPT-4o via OR' },
            { id: 'anthropic/claude-sonnet-4-6', desc: 'Claude via OR' },
            { id: 'meta-llama/llama-3.3-70b-instruct', desc: 'Llama 3.3 70B' },
            { id: 'deepseek/deepseek-r1', desc: 'DeepSeek R1' },
            { id: 'deepseek/deepseek-chat', desc: 'DeepSeek V3' },
            { id: 'qwen/qwen-2.5-72b-instruct', desc: 'Qwen2.5 72B' },
            { id: 'nvidia/nemotron-3-ultra-550b-a55b', desc: 'Nemotron 3 Ultra' },
            { id: 'mistralai/mixtral-8x22b-instruct', desc: 'Mixtral 8x22B' },
            { id: 'google/gemma-2-27b-it', desc: 'Gemma 2 27B' },
        ],
    },
    groq: {
        label: 'Groq',
        models: [
            { id: 'llama-3.3-70b-versatile', desc: 'Llama 3.3 70B' },
            { id: 'llama-3.1-8b-instant', desc: 'Llama 3.1 8B fast' },
            { id: 'openai/gpt-oss-120b', desc: 'GPT-OSS 120B' },
            { id: 'qwen/qwen3.6-27b', desc: 'Qwen 3.6 27B' },
            { id: 'deepseek-r1-distill-llama-70b', desc: 'DeepSeek R1 70B' },
            { id: 'mistral-saba-24b', desc: 'Mistral Saba 24B' },
            { id: 'gemma2-9b-it', desc: 'Gemma 2 9B' },
        ],
    },
    together: {
        label: 'Together AI',
        models: [
            { id: 'meta-llama/Llama-3.3-70B-Instruct-Turbo', desc: 'Llama 3.3 70B' },
            { id: 'meta-llama/Meta-Llama-3.1-405B-Instruct-Turbo', desc: 'Llama 3.1 405B' },
            { id: 'deepseek-ai/DeepSeek-V3', desc: 'DeepSeek V3' },
            { id: 'deepseek-ai/DeepSeek-R1', desc: 'DeepSeek R1' },
            { id: 'Qwen/Qwen2.5-72B-Instruct-Turbo', desc: 'Qwen2.5 72B' },
            { id: 'Qwen/Qwen2.5-Coder-32B-Instruct', desc: 'Qwen2.5 Coder 32B' },
            { id: 'mistralai/Mixtral-8x7B-Instruct-v0.1', desc: 'Mixtral 8x7B' },
        ],
    },
    ollama: {
        label: 'Ollama (local)',
        models: [
            { id: 'llama3.3', desc: 'Llama 3.3' },
            { id: 'llama3.1', desc: 'Llama 3.1' },
            { id: 'qwen2.5', desc: 'Qwen2.5' },
            { id: 'deepseek-r1', desc: 'DeepSeek R1' },
            { id: 'gemma2', desc: 'Gemma 2' },
            { id: 'mistral', desc: 'Mistral' },
            { id: 'phi4', desc: 'Phi-4' },
        ],
    },
    huggingface: {
        label: 'HuggingFace',
        models: [
            { id: 'meta-llama/Llama-3.3-70B-Instruct', desc: 'Llama 3.3 70B' },
            { id: 'meta-llama/Llama-3.1-8B-Instruct', desc: 'Llama 3.1 8B' },
            { id: 'Qwen/Qwen2.5-72B-Instruct', desc: 'Qwen2.5 72B' },
            { id: 'deepseek-ai/DeepSeek-R1', desc: 'DeepSeek R1' },
            { id: 'google/gemma-2-27b-it', desc: 'Gemma 2 27B' },
            { id: 'mistralai/Mistral-7B-Instruct-v0.3', desc: 'Mistral 7B' },
        ],
    },
};

export const BACKEND_SUPPORTED = new Set([
    'anthropic', 'openai', 'google-ai', 'openrouter',
    'groq', 'together', 'ollama', 'huggingface',
]);

export const SLASH_COMMANDS = [
    { id: 'clear', label: '/clear', desc: 'Clear conversation history' },
    { id: 'model', label: '/model', desc: 'Switch model / provider' },
    { id: 'evolve', label: '/evolve', desc: 'Run GEPA skill evolution — /evolve <skill-name>' },
    { id: 'caveman', label: '/caveman', desc: 'Toggle terse caveman mode (off: /caveman off)' },
    { id: 'mece', label: '/mece', desc: 'Toggle structured MECE reasoning (off: /mece off)', agentOnly: true },
];

export const TASK_MUTATING_TOOLS = new Set([
    'claim_task', 'submit_task', 'approve_task', 'reject_task',
    'request_rework', 'hold_task', 'delegate_steps', 'complete_step',
]);

export function formatTime(ts: number): string {
    return new Date(ts).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
}

export function shortModelLabel(modelId: string): string {
    for (const { models } of Object.values(MODEL_CATALOG)) {
        const found = models.find((m) => m.id === modelId);
        if (found) {
            const name = found.id.split('-');
            if (name[0] === 'claude') return `${name[1]}-${name[2]}`;
            return found.id.split('-').slice(0, 2).join('-');
        }
    }
    return modelId.split('-').slice(0, 3).join('-');
}

export function estimateTokens(messages: ChatMessage[]): number {
    return Math.round(messages.reduce((sum, m) => sum + m.content.length / 4, 0));
}

export function isGrouped(thread: ChatMessage[], idx: number): boolean {
    if (idx === 0) return false;
    const curr = thread[idx];
    const prev = thread[idx - 1];
    return curr.role === prev.role && curr.timestamp - prev.timestamp < 120_000;
}

export function conversationFor(thread: ChatMessage[]): ChatTurn[] {
    return thread.flatMap((m) => (
        (m.role === 'user' || m.role === 'assistant') && !m.steer && m.content.trim()
            ? [{ role: m.role, content: m.content }]
            : []
    ));
}

export function settleWaiting(thread: ChatMessage[], texts: string[], steer: 'queued' | undefined): ChatMessage[] {
    let remaining = texts.length;
    const updated = thread.map((m) => {
        if (remaining === 0 || !m.steer) return m;
        remaining -= 1;
        return { ...m, steer };
    });
    const now = Date.now();
    const fromElsewhere = texts.slice(texts.length - remaining).map((content, i): ChatMessage => ({
        id: `u-${now}-${i}`,
        role: 'user',
        content,
        timestamp: now,
        steer,
    }));
    return [...updated, ...fromElsewhere];
}

export function settleOpenCards(thread: ChatMessage[]): ChatMessage[] {
    const openTakeovers = thread.flatMap((m) => (m.takeover?.state === 'waiting' ? [m.takeover.origin] : []));
    const takeoverIds = new Set(thread.flatMap((m) => (m.takeover?.state === 'waiting' ? [m.id] : [])));
    const droppedMessages = new Set(openTakeovers.flatMap((origin) => (origin.userMessageId ? [origin.userMessageId] : [])));
    const unansweredApprovals = new Set(openTakeovers.flatMap((origin) => (origin.approvalCardId ? [origin.approvalCardId] : [])));
    return thread
        .filter((m) => !takeoverIds.has(m.id) && !droppedMessages.has(m.id))
        .map((m) => (m.approval && (m.approval.state === 'waiting' || unansweredApprovals.has(m.id))
            ? { ...m, approval: { ...m.approval, state: 'superseded' as const } }
            : m));
}

export function extractDraftJson(text: string): string | null {
    const candidates: string[] = [];
    const fenced = text.matchAll(/```(?:json)?\s*([\s\S]*?)```/gi);
    for (const match of fenced) {
        if (match[1]?.trim()) candidates.push(match[1].trim());
    }

    const firstObject = text.indexOf('{');
    const lastObject = text.lastIndexOf('}');
    if (firstObject !== -1 && lastObject > firstObject) {
        candidates.push(text.slice(firstObject, lastObject + 1).trim());
    }

    const firstArray = text.indexOf('[');
    const lastArray = text.lastIndexOf(']');
    if (firstArray !== -1 && lastArray > firstArray) {
        candidates.push(text.slice(firstArray, lastArray + 1).trim());
    }

    for (const raw of candidates) {
        try {
            const parsed = JSON.parse(raw);
            const payload = Array.isArray(parsed) ? { steps: parsed } : parsed;
            if (Array.isArray(payload?.steps) && payload.steps.length > 0) return raw;
        } catch {
            // try next candidate
        }
    }
    return null;
}

export function formatEvaluation(value: number) {
    return `${Math.round(value * 100)}%`;
}
