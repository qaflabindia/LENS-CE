export const AGENT_EXECUTION_CANDIDATE_KIND = 'AI_AGENT' as const;

// ── Provider keys ─────────────────────────────────────────────────────────────
export const ANTHROPIC_PROVIDER_KEY    = 'anthropic'    as const;
export const OPENAI_PROVIDER_KEY       = 'openai'       as const;
export const OPENROUTER_PROVIDER_KEY   = 'openrouter'   as const;
export const HUGGINGFACE_PROVIDER_KEY  = 'huggingface'  as const;
export const GROQ_PROVIDER_KEY         = 'groq'         as const;
export const TOGETHER_PROVIDER_KEY     = 'together'     as const;
export const OLLAMA_PROVIDER_KEY       = 'ollama'       as const;
export const GOOGLE_AI_PROVIDER_KEY    = 'google-ai'    as const;

// ── Default models ────────────────────────────────────────────────────────────
export const DEFAULT_ANTHROPIC_MODEL    = 'claude-opus-5'                             as const;
export const DEFAULT_OPENAI_MODEL       = 'gpt-4o'                                    as const;
export const DEFAULT_OPENROUTER_MODEL   = 'anthropic/claude-sonnet-4-6'               as const;
export const DEFAULT_HUGGINGFACE_MODEL  = 'meta-llama/Llama-3.3-70B-Instruct'         as const;
export const DEFAULT_GROQ_MODEL         = 'llama-3.3-70b-versatile'                   as const;
export const DEFAULT_TOGETHER_MODEL     = 'meta-llama/Llama-3.3-70B-Instruct-Turbo'   as const;
export const DEFAULT_OLLAMA_MODEL       = 'qwen3:4b'                                  as const;
export const FALLBACK_OLLAMA_MODEL      = 'phi4:mini'                                  as const;
export const DEFAULT_GOOGLE_AI_MODEL    = 'gemini-2.0-flash'                          as const;

// ── Base URLs ─────────────────────────────────────────────────────────────────
export const OPENAI_BASE_URL       = 'https://api.openai.com/v1'                                  as const;
export const OPENROUTER_BASE_URL   = 'https://openrouter.ai/api/v1'                               as const;
export const HUGGINGFACE_BASE_URL  = 'https://api-inference.huggingface.co/v1'                    as const;
export const GROQ_BASE_URL         = 'https://api.groq.com/openai/v1'                             as const;
export const TOGETHER_BASE_URL     = 'https://api.together.xyz/v1'                                as const;
export const OLLAMA_BASE_URL       = 'http://localhost:11434/v1'                                   as const;
export const GOOGLE_AI_BASE_URL    = 'https://generativelanguage.googleapis.com/v1beta/openai/'   as const;

export const AGENT_PROVIDER_KEYS = [
    ANTHROPIC_PROVIDER_KEY,
    OPENAI_PROVIDER_KEY,
    OPENROUTER_PROVIDER_KEY,
    HUGGINGFACE_PROVIDER_KEY,
    GROQ_PROVIDER_KEY,
    TOGETHER_PROVIDER_KEY,
    OLLAMA_PROVIDER_KEY,
    GOOGLE_AI_PROVIDER_KEY,
] as const;

export type AgentProviderKey = typeof AGENT_PROVIDER_KEYS[number];

// ── Resilience ───────────────────────────────────────────────────────────────
// Both the Anthropic and OpenAI SDKs retry 408/409/429/5xx responses (incl.
// Anthropic's 529 "overloaded_error") internally with exponential backoff —
// their own default is 2. During a genuine provider capacity spike that's too
// few; org settings.maxRetries can override this per org/provider.
export const DEFAULT_PROVIDER_MAX_RETRIES = 5;

export interface AgentProviderMetadata {
    key: AgentProviderKey;
    label: string;
    defaultModel: string;
    defaultBaseUrl: string;
    defaultSecretReference: string;
}

export const AGENT_PROVIDER_CATALOG: readonly AgentProviderMetadata[] = [
    {
        key: ANTHROPIC_PROVIDER_KEY,
        label: 'Anthropic',
        defaultModel: DEFAULT_ANTHROPIC_MODEL,
        defaultBaseUrl: '',
        defaultSecretReference: 'ANTHROPIC_API_KEY',
    },
    {
        key: OPENAI_PROVIDER_KEY,
        label: 'OpenAI',
        defaultModel: DEFAULT_OPENAI_MODEL,
        defaultBaseUrl: OPENAI_BASE_URL,
        defaultSecretReference: 'OPENAI_API_KEY',
    },
    {
        key: OPENROUTER_PROVIDER_KEY,
        label: 'OpenRouter',
        defaultModel: DEFAULT_OPENROUTER_MODEL,
        defaultBaseUrl: OPENROUTER_BASE_URL,
        defaultSecretReference: 'OPENROUTER_API_KEY',
    },
    {
        key: HUGGINGFACE_PROVIDER_KEY,
        label: 'HuggingFace',
        defaultModel: DEFAULT_HUGGINGFACE_MODEL,
        defaultBaseUrl: HUGGINGFACE_BASE_URL,
        defaultSecretReference: 'HF_TOKEN',
    },
    {
        key: GROQ_PROVIDER_KEY,
        label: 'Groq',
        defaultModel: DEFAULT_GROQ_MODEL,
        defaultBaseUrl: GROQ_BASE_URL,
        defaultSecretReference: 'GROQ_API_KEY',
    },
    {
        key: TOGETHER_PROVIDER_KEY,
        label: 'Together AI',
        defaultModel: DEFAULT_TOGETHER_MODEL,
        defaultBaseUrl: TOGETHER_BASE_URL,
        defaultSecretReference: 'TOGETHER_API_KEY',
    },
    {
        key: OLLAMA_PROVIDER_KEY,
        label: 'Ollama',
        defaultModel: DEFAULT_OLLAMA_MODEL,
        defaultBaseUrl: OLLAMA_BASE_URL,
        defaultSecretReference: 'OLLAMA_API_KEY',
    },
    {
        key: GOOGLE_AI_PROVIDER_KEY,
        label: 'Google AI',
        defaultModel: DEFAULT_GOOGLE_AI_MODEL,
        defaultBaseUrl: GOOGLE_AI_BASE_URL,
        defaultSecretReference: 'GEMINI_API_KEY',
    },
];

export function isAgentProviderKey(value: string): value is AgentProviderKey {
    return AGENT_PROVIDER_KEYS.some((key) => key === value);
}

export function agentProviderMetadata(value: string): AgentProviderMetadata | undefined {
    return AGENT_PROVIDER_CATALOG.find((provider) => provider.key === value);
}

export const EXECUTION_CANDIDATE_KINDS = ['AI_AGENT', 'CUSTOM_COMPATIBLE', 'EXTERNAL'] as const;
export type ExecutionCandidateKind = typeof EXECUTION_CANDIDATE_KINDS[number];

export const CAPABILITY_NAMES = {
    CLAIM_TASK: 'claim_task',
    COMPLETE_STEP: 'complete_step',
    SUBMIT_TASK: 'submit_task',
    APPROVE_TASK: 'approve_task',
    REJECT_TASK: 'reject_task',
    REQUEST_REWORK: 'request_rework',
    HEARTBEAT: 'heartbeat',
    LOG_EVENT: 'log_event',
    HOLD_TASK: 'hold_task',
    SUBMIT_VISUAL_EVIDENCE: 'submit_visual_evidence',
    RECORD_POLICY_EVIDENCE: 'record_policy_evidence',
    DELEGATE_STEPS: 'delegate_steps',
    QUERY_TASKS: 'query_tasks',
    // ── Skills ────────────────────────────────────────────────────────────────
    SKILLS_LIST:  'skills_list',
    SKILL_VIEW:   'skill_view',
    SKILL_MANAGE: 'skill_manage',
    // ── Data / file I/O ───────────────────────────────────────────────────────
    LIST_SHARED_FILES: 'list_shared_files',
    READ_SHARED_FILE:  'read_shared_file',
    VALIDATE_FILE:     'validate_file',
    GENERATE_REPORT:   'generate_report',
    CONVERT_PDF_TO_PPTX: 'convert_pdf_to_pptx',
    EXTRACT_PDF_TEXT:  'extract_pdf_text',
    GRC_ATTACH_EVIDENCE: 'grc_attach_evidence',
    GRC_QUERY_POSTURE:   'grc_query_posture',
    GRC_RECORD_CONTROL_TEST: 'grc_record_control_test',
    RETRIEVE_OUTPUT:   'retrieve_output',
    RECALL_MEMORY:     'recall_memory',
    // ── Workflow design ───────────────────────────────────────────────────────
    ANALYZE_TASK_CONTEXT: 'analyze_task_context',
    // ── MCP protocol (Claude Code-style: discover + call any MCP server) ─────
    MCP_FETCH:           'mcp_fetch',
    ADD_MCP_SERVER:      'add_mcp_server',
    LIST_MCP_TOOLS:      'list_mcp_tools',
    CALL_MCP_TOOL:       'call_mcp_tool',
    // ── Connector helpers (static config approach, kept for compatibility) ────
    REGISTER_CONNECTOR:  'register_connector',
    USE_CONNECTOR:       'use_connector',
    // ── Coding / workspace I/O ─────────────────────────────────────────────────
    CODE_READ_FILE:      'code_read_file',
    CODE_WRITE_FILE:     'code_write_file',
    CODE_LIST_DIRECTORY: 'code_list_directory',
    CODE_SEARCH:         'code_search',
    CODE_RUN_SCRIPT:     'code_run_script',
    PYTHON_ENVIRONMENT:  'python_environment',
    ENVIRONMENT_SETUP:   'environment_setup',
    DISCOVER_LOCAL_SERVICES: 'discover_local_services',
    // ── Internet ───────────────────────────────────────────────────────────────
    WEB_FETCH:           'web_fetch',
    // ── Capability governance ─────────────────────────────────────────────────
    DISCOVER_CAPABILITIES:      'discover_capabilities',
    REQUEST_CAPABILITY_SETUP:   'request_capability_setup',
    // ── Persistent agent runtime ──────────────────────────────────────────────
    SESSION_SEARCH:             'session_search',
    SKILL_CURATOR:              'skill_curator',
} as const;

export type AgentCapabilityName = typeof CAPABILITY_NAMES[keyof typeof CAPABILITY_NAMES];

export const INITIAL_AGENT_CAPABILITY_NAMES = Object.values(CAPABILITY_NAMES);
