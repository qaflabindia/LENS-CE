/**
 * ToolsetAvailabilityService
 *
 * Hermes-style toolset availability registry for the LENS runtime.
 *
 * A "toolset" is a named bundle of external capability (e.g. 'pdf_renderer',
 * 'code_executor', 'browser'). Each capability that has non-trivial runtime
 * requirements declares those toolsets in AgentCapability.requires.toolsets.
 * The executor checks this service before dispatching the handler.
 *
 * Availability is driven by environment variables so it can be flipped per
 * deployment without code changes — the Hermes "setup metadata" pattern.
 *
 *   LENS_ENABLED_TOOLSETS=pdf_renderer,pdf_renderer_rich,code_executor
 *
 * If the variable is absent, a set of safe defaults is applied (see below).
 *
 * Per-org overrides are intentionally deferred — the env-var layer is
 * sufficient for the initial adoption. Org-level overrides can be layered
 * on top later via a DB-backed table if needed.
 */

export interface ToolsetDescriptor {
    name: string;
    label: string;
    description: string;
    /** Whether this toolset can be enabled without code changes (env var / config flip). */
    selfServiceable: boolean;
    /** Suggested config key or env var name for admins. */
    configKey: string;
    /** Instructions shown in the UI setup card when this toolset is unavailable. */
    setupInstructions: string;
}

const TOOLSET_DESCRIPTORS: Record<string, ToolsetDescriptor> = {
    internet_access: {
        name: 'internet_access',
        label: 'Internet Access (Web Fetch)',
        description: 'Allows agents to fetch content from public URLs. No API key required.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "internet_access" to the LENS_ENABLED_TOOLSETS environment variable and restart. No API key needed.',
    },
    internet_search: {
        name: 'internet_search',
        label: 'Internet Search',
        description: 'Allows agents to search the web using a search API (Tavily, Serper, or Bing). Requires an API key.',
        selfServiceable: true,
        configKey: 'LENS_SEARCH_API_KEY',
        setupInstructions: 'Set LENS_SEARCH_API_KEY (get one from tavily.com — free tier available) and LENS_SEARCH_PROVIDER=tavily, then add "internet_search" to LENS_ENABLED_TOOLSETS.',
    },
    pdf_renderer: {
        name: 'pdf_renderer',
        label: 'Basic PDF Renderer',
        description: 'Built-in text-to-PDF renderer. No external dependencies.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "pdf_renderer" to the LENS_ENABLED_TOOLSETS environment variable and restart the server.',
    },
    pdf_renderer_rich: {
        name: 'pdf_renderer_rich',
        label: 'Rich PDF Renderer (pdfkit)',
        description: 'Template-based PDF generation with fonts, tables, and layout. Requires pdfkit npm package.',
        selfServiceable: false,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Run "npm install pdfkit" in the server directory, add "pdf_renderer_rich" to LENS_ENABLED_TOOLSETS, then restart.',
    },
    document_conversion: {
        name: 'document_conversion',
        label: 'Document Conversion (PDF → PPTX)',
        description: 'Converts PDF files into PowerPoint decks — one slide per page, extracted text as bullets, full page text as speaker notes. Built-in (pdf-parse + pptxgenjs), no external services.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "document_conversion" to the LENS_ENABLED_TOOLSETS environment variable and restart the server. Both dependencies (pdf-parse, pptxgenjs) ship with LENS by default.',
    },
    code_executor: {
        name: 'code_executor',
        label: 'Code Executor',
        description: 'Allows agents to run sandboxed code (Node.js / Python). Requires a sandboxed server environment.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "code_executor" to LENS_ENABLED_TOOLSETS. Ensure the server runs in a sandboxed environment before enabling.',
    },
    browser: {
        name: 'browser',
        label: 'Browser Automation',
        description: 'Allows agents to control a headless browser (Playwright). Disabled by default.',
        selfServiceable: false,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Run "npx playwright install --with-deps chromium", add "browser" to LENS_ENABLED_TOOLSETS, then restart.',
    },
    terminal: {
        name: 'terminal',
        label: 'Terminal / Shell',
        description: 'Allows agents to run shell commands. HIGH RISK — disabled by default, requires explicit admin approval for each invocation.',
        selfServiceable: false,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "terminal" to LENS_ENABLED_TOOLSETS. All terminal commands will still require human approval before execution.',
    },
    email_sender: {
        name: 'email_sender',
        label: 'Email Sender',
        description: 'Allows agents to send email notifications. Requires SMTP configuration.',
        selfServiceable: true,
        configKey: 'LENS_SMTP_HOST',
        setupInstructions: 'Set LENS_SMTP_HOST, LENS_SMTP_PORT, LENS_SMTP_USER, LENS_SMTP_PASS, then add "email_sender" to LENS_ENABLED_TOOLSETS.',
    },
    mcp: {
        name: 'mcp',
        label: 'MCP Connector (Local & Private Network)',
        description:
            'Allows agents to make authenticated HTTP requests to MCP-compatible services on localhost or private networks — ' +
            'including Apache Superset, local REST APIs, and any MCP server reachable from the LENS host.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions: 'Add "mcp" to LENS_ENABLED_TOOLSETS and restart. No additional API key needed — service credentials are passed per-request.',
    },
    environment_admin: {
        name: 'environment_admin',
        label: 'Environment Admin (Stack Setup)',
        description:
            'Allows agents to inspect the system environment, generate install plans via the DSPy planner, and execute ' +
            'shell commands to provision tech stacks (pip, npm, apt, cargo, etc.). HIGH RISK — admin sessions only.',
        selfServiceable: true,
        configKey: 'LENS_ENABLED_TOOLSETS',
        setupInstructions:
            'Add "environment_admin" to LENS_ENABLED_TOOLSETS and restart. ' +
            'Only enable for admin agent sessions running inside a sandboxed container. ' +
            'Requires /opt/lens-python/bin/python (or LENS_PYTHON_SEED_VENV) for the DSPy planner.',
    },
};

/**
 * Toolsets that are available by default when LENS_ENABLED_TOOLSETS is not
 * explicitly set. Only safe, built-in capabilities are in this list.
 * internet_access is enabled by default — read-only public URL fetching is low-risk.
 *
 * 'mcp' (allows requests to localhost/private-network endpoints by design) and
 * 'code_executor' (arbitrary Node/Python execution) are deliberately excluded —
 * both require an operator to explicitly opt in via LENS_ENABLED_TOOLSETS after
 * confirming the server runs in a sandboxed environment.
 */
const DEFAULT_ENABLED: ReadonlySet<string> = new Set([
    'pdf_renderer',
    'internet_access',
    'email_sender',
]);

export class ToolsetAvailabilityService {
    private readonly baseEnabled: Set<string>;

    constructor() {
        const envValue = process.env.LENS_ENABLED_TOOLSETS;
        if (envValue) {
            this.baseEnabled = new Set(
                envValue.split(',').map((s) => s.trim()).filter(Boolean),
            );
        } else {
            this.baseEnabled = new Set(DEFAULT_ENABLED);
        }
    }

    /**
     * Check whether a toolset is enabled at the platform level.
     * Availability is determined solely by LENS_ENABLED_TOOLSETS (or the
     * defaults) and any admin-issued global enables via enableGlobally().
     * There is no per-session or per-task runtime override mechanism.
     */
    isEnabled(toolset: string): boolean {
        return this.baseEnabled.has(toolset);
    }

    /**
     * Enable a toolset at the platform level for the current process lifetime.
     * Persisted via SystemToolsetConfig — ToolsetService calls this after DB write.
     */
    enableGlobally(toolset: string): void {
        this.baseEnabled.add(toolset);
    }

    /**
     * Disable a toolset at the platform level for the current process lifetime.
     * Only called by ToolsetService after a Sovereign Admin DB write.
     */
    disableGlobally(toolset: string): void {
        this.baseEnabled.delete(toolset);
    }

    /**
     * Sync the live enabled set from DB rows on server startup.
     * Call once after Prisma is ready.
     */
    async syncFromDb(db: { systemToolsetConfig: { findMany: () => Promise<Array<{ name: string; enabled: boolean }>> } }) {
        const rows = await db.systemToolsetConfig.findMany();
        for (const row of rows) {
            if (row.enabled) {
                this.baseEnabled.add(row.name);
            } else {
                this.baseEnabled.delete(row.name);
            }
        }
    }

    getDescriptor(toolset: string): ToolsetDescriptor | null {
        return TOOLSET_DESCRIPTORS[toolset] ?? null;
    }

    listEnabled(): ToolsetDescriptor[] {
        return [...this.baseEnabled]
            .map((name) => TOOLSET_DESCRIPTORS[name] ?? { name, label: name, description: '', selfServiceable: false, configKey: 'LENS_ENABLED_TOOLSETS', setupInstructions: '' });
    }

    listAll(): ToolsetDescriptor[] {
        return Object.values(TOOLSET_DESCRIPTORS).map((d) => ({
            ...d,
            available: this.baseEnabled.has(d.name),
        })) as ToolsetDescriptor[];
    }
}

export const toolsetAvailability = new ToolsetAvailabilityService();
