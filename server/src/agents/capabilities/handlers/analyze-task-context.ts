import { registerCapability } from '../capability.registry.js';
import { ok } from '../helpers.js';
import { CAPABILITY_NAMES } from '../../constants.js';
import { randomUUID } from 'node:crypto';
import prisma from '../../../lib/prisma.js';
import { TenantSecretVaultService } from '../../../services/tenant-secret-vault.service.js';
import { createAgentProvider } from '../../providers/provider.factory.js';
import { defaultProviderAuthReference, defaultProviderModel } from '../../../utils/provider-auth.js';
import type { AgentRunInput } from '../../types.js';

// ── Domain knowledge base ─────────────────────────────────────────────────────
// LLM chooses the domain; these patterns supply the governance best-practices
// for that domain. Never used for classification — that's the LLM's job.

const DOMAIN_PATTERNS: Record<string, {
    name: string;
    description: string;
    keyPrinciples: string[];
    recommendedSteps: string[];
    commonPitfalls: string[];
    probeQuestions: string[];
}> = {
    financial: {
        name: 'Financial Control Workflow',
        description: 'Requires maker-checker separation, audit trails, and defined exception escalation paths.',
        keyPrinciples: [
            'Maker-checker: the person who initiates cannot be the same person who approves.',
            'Every transaction must have an audit trail capturing who, what, when, and why.',
            'Exception handling must be defined before exceptions occur — not improvised.',
            'Amounts above threshold always require a second level of review.',
            'No value should move without documented approval.',
        ],
        recommendedSteps: [
            'Data Collection / Input',
            'Validation & Reconciliation',
            'Exception Handling',
            'First-level Review',
            'Manager / Finance Approval',
            'Processing / Execution',
            'Audit Sign-off & Archival',
        ],
        commonPitfalls: [
            'Self-approval — the initiator and approver are the same person.',
            'Missing escalation path for exceptions and anomalies.',
            'No audit trail for manual overrides.',
            'Skipping reconciliation before processing.',
        ],
        probeQuestions: [
            'What is the approval threshold — at what amount does a second approver kick in?',
            'Who are the initiators vs approvers in this process?',
            'What data sources need to be reconciled?',
            'What happens when an exception or discrepancy is found?',
        ],
    },
    hr: {
        name: 'HR Governance Workflow',
        description: 'People-process workflows require policy compliance, documented scoring, and cooling periods for adverse decisions.',
        keyPrinciples: [
            'Document scoring criteria before evaluation begins to prevent retrospective bias.',
            'Approvals must precede any commitment, offer, or communication.',
            'Cooling periods are mandatory for adverse decisions.',
            'All decisions must have a documented rationale.',
            'Handoffs between HR, hiring manager, and legal must be explicit.',
        ],
        recommendedSteps: [
            'Intake & Requirements Definition',
            'Screening / Assessment',
            'Scoring & Documentation',
            'HR Policy Review',
            'Approval',
            'Communication & Execution',
            'Record & Closure',
        ],
        commonPitfalls: [
            'Selection without documented scoring criteria.',
            'Communicating a decision before it is formally approved.',
            'Missing cooling period for adverse actions.',
            'Incomplete documentation trail.',
        ],
        probeQuestions: [
            'Who initiates this process and who has approval authority?',
            'Are there regulatory or policy requirements that govern this action?',
            'What is the timeline and who must be notified at each stage?',
            'Is this a recurring process or a one-time event?',
        ],
    },
    data: {
        name: 'Data Quality Pipeline',
        description: 'Data pipelines require schema validation before transformation, lineage tracking, and human sign-off before publication.',
        keyPrinciples: [
            'Validate schema and quality before transformation — not after.',
            'Track data lineage at every transformation step.',
            'Never publish or share data without a human quality sign-off.',
            'Idempotency: re-running a step must produce the same result.',
            'Source and destination must be verified before any load operation.',
        ],
        recommendedSteps: [
            'Source Identification & Access',
            'Data Extraction',
            'Schema & Quality Validation',
            'Transformation / Enrichment',
            'Output Validation',
            'Human Review & Sign-off',
            'Publish / Load',
        ],
        commonPitfalls: [
            'Transforming data without validating it upstream first.',
            'Publishing without human review.',
            'No lineage documentation.',
            'Missing rollback path if the load fails.',
        ],
        probeQuestions: [
            'What are the source systems and in what format is the data extracted?',
            'What transformations or enrichment are required?',
            'Who signs off on the data quality before publication?',
            'What are the quality thresholds — at what error rate do we stop?',
        ],
    },
    content: {
        name: 'Content Production Workflow',
        description: 'Editorial workflows require an approved brief before creation and at least one human review before publication.',
        keyPrinciples: [
            'Brief must be approved before creation begins — not after.',
            'At least one editorial review before any publication.',
            'Feedback must be captured and traceable to specific drafts.',
            'Clear definition of "done" — what does the final state look like?',
        ],
        recommendedSteps: [
            'Brief & Scope Definition',
            'Brief Approval',
            'Draft Creation',
            'Self-Review / Checklist',
            'Editorial Review',
            'Revisions',
            'Final Approval',
            'Publish',
        ],
        commonPitfalls: [
            'Starting creation without an approved brief.',
            'Publishing without at least one editorial review.',
            'Unclear definition of the final deliverable.',
            'No version control — working off untracked drafts.',
        ],
        probeQuestions: [
            'Who defines the brief and who must approve it?',
            'What is the content type and target audience?',
            'Who reviews drafts — internal SME, legal, client?',
            'Are there brand, compliance, or legal constraints on the content?',
        ],
    },
    tech: {
        name: 'Engineering Delivery Workflow',
        description: 'Software delivery requires independent code review, QA, and a rollback plan before any production deployment.',
        keyPrinciples: [
            'No code ships without peer review — the author cannot be the sole reviewer.',
            'QA must be independent of the developer who built the feature.',
            'A rollback plan must exist before production deployment begins.',
            'Monitor for at least 15 minutes after any production change.',
        ],
        recommendedSteps: [
            'Requirements & Design',
            'Implementation',
            'Code Review',
            'QA / Testing',
            'Staging Verification',
            'Release Approval',
            'Production Deploy',
            'Post-Deploy Monitoring',
        ],
        commonPitfalls: [
            'Skipping a rollback plan.',
            'Self-review without peer review.',
            'No post-deploy monitoring or alerting.',
            'Testing only in isolation — missing integration scenarios.',
        ],
        probeQuestions: [
            'What environments does this go through (dev → staging → prod)?',
            'Who is the code reviewer and who owns QA sign-off?',
            'What is the rollback mechanism if the deployment fails?',
            'Are there feature flags, canary releases, or other risk mitigation strategies?',
        ],
    },
    legal: {
        name: 'Legal & Compliance Workflow',
        description: 'Legal processes require risk assessment before drafting, mandatory legal review, and full chain-of-custody archival.',
        keyPrinciples: [
            'Risk assessment must precede drafting — never draft without understanding the risk.',
            'Legal review is never optional regardless of time pressure.',
            'Archive with full chain of custody for every version and approval.',
            'Execution only after all sign-offs are explicitly documented.',
        ],
        recommendedSteps: [
            'Intake & Context',
            'Risk Assessment',
            'Drafting / Analysis',
            'Internal Review',
            'Legal Review',
            'Stakeholder Sign-off',
            'Execution',
            'Archival',
        ],
        commonPitfalls: [
            'Urgency bypassing legal review.',
            'Archiving only the final version without the full history.',
            'Executing before all sign-offs are documented.',
            'Missing risk assessment at the start.',
        ],
        probeQuestions: [
            'What is the regulatory or legal context — which laws or standards apply?',
            'Who must review and sign off — legal, compliance, executive?',
            'What is the retention period and archival requirement?',
            'What are the consequences of a breach or error in this process?',
        ],
    },
    client: {
        name: 'Client Service Workflow',
        description: 'Client-facing workflows require triage before action, client confirmation of resolution, and a defined escalation path.',
        keyPrinciples: [
            'Triage defines priority and route before any action is taken.',
            'Client must explicitly confirm that the resolution meets their needs.',
            'Escalation path must be defined and known before issues arise.',
            'SLA tracking at every handoff — time must be measured.',
        ],
        recommendedSteps: [
            'Intake & Triage',
            'Initial Assessment',
            'Action Plan Definition',
            'Resolution / Execution',
            'Quality Check',
            'Client Communication & Confirmation',
            'Closure & Feedback',
        ],
        commonPitfalls: [
            'Acting before triaging — jumping to resolution without understanding the issue.',
            'Closing without client confirmation.',
            'No defined escalation path for complex or sensitive cases.',
            'Missing SLA tracking.',
        ],
        probeQuestions: [
            'What triggers this process — how does a request come in?',
            'What are the SLA targets for initial response and resolution?',
            'Who handles escalations and at what point does escalation trigger?',
            'How does the client confirm resolution is satisfactory?',
        ],
    },
    operations: {
        name: 'Operations Control Workflow',
        description: 'Operational processes require readiness checks before execution and independent completion verification.',
        keyPrinciples: [
            'Verify readiness before executing — not mid-execution.',
            'Exception handling must be defined before exceptions occur.',
            'Completion must be verified by someone other than the executor.',
            'Handoffs require explicit acknowledgment — no implicit passing.',
        ],
        recommendedSteps: [
            'Planning & Readiness Check',
            'Preparation',
            'Execution',
            'Mid-point Check',
            'Exception Handling (if triggered)',
            'Completion Verification',
            'Handoff & Sign-off',
        ],
        commonPitfalls: [
            'Skipping the readiness check under time pressure.',
            'Self-verification of completion.',
            'Implicit handoffs without acknowledgment.',
            'No mid-point check on long-running operations.',
        ],
        probeQuestions: [
            'Who executes this process and who verifies completion?',
            'What does a "readiness" state look like before execution can begin?',
            'What are the most common failure modes and how are they handled?',
            'How long does this process take and are there natural checkpoints?',
        ],
    },
    general: {
        name: 'General Task Workflow',
        description: 'Standard workflow with planning, execution, review, and explicit sign-off.',
        keyPrinciples: [
            'Define success criteria before starting.',
            'At least one review step is always required.',
            'Approval must be explicit — not assumed.',
            'Document what was done, by whom, and when.',
        ],
        recommendedSteps: [
            'Planning & Scoping',
            'Execution',
            'Self-Review',
            'Peer / Expert Review',
            'Approval',
            'Closure & Documentation',
        ],
        commonPitfalls: [
            'Starting without clear success criteria.',
            'Skipping the review step when under time pressure.',
            'Assuming implicit approval.',
            'Missing documentation of what was done.',
        ],
        probeQuestions: [
            'What does a successful outcome look like for this task?',
            'Who does the work and who reviews / approves the output?',
            'Are there dependencies — what must exist before this task can start?',
            'What can go wrong and what is the fallback?',
        ],
    },
};

// Kept as degraded fallback only — used when the org has no configured LLM provider.
const DOMAIN_KEYWORDS: Array<{ domain: string; keywords: string[] }> = [
    { domain: 'financial', keywords: ['invoice', 'payment', 'reconcil', 'budget', 'expense', 'financial', 'accounting', 'audit', 'tax', 'revenue', 'cost', 'vendor', 'procurement', 'purchase order', 'ledger', 'journal', 'bank', 'forex', 'treasury', 'ap ', 'ar ', 'cashflow'] },
    { domain: 'hr', keywords: ['hire', 'recruit', 'onboard', 'employee', 'payroll', 'performance review', 'leave request', 'talent', 'interview', 'offer letter', 'termination', 'promotion', 'headcount', 'workforce', 'pip '] },
    { domain: 'data', keywords: ['data pipeline', 'etl', 'dataset', 'data validation', 'data export', 'data import', 'sql query', 'data report', 'data analysis', 'csv upload', 'data quality', 'data processing'] },
    { domain: 'content', keywords: ['content', 'write', 'publish', 'article', 'blog', 'copywriting', 'draft', 'editorial', 'proofread', 'creative brief', 'marketing campaign', 'newsletter'] },
    { domain: 'tech', keywords: ['deploy', 'software release', 'code review', 'bug fix', 'feature', 'sprint', 'engineering', 'qa testing', 'ci/cd', 'pull request', 'devops', 'infrastructure', 'api', 'rollout'] },
    { domain: 'legal', keywords: ['contract', 'legal', 'compliance', 'regulatory', 'policy', 'nda', 'gdpr', 'risk assessment', 'due diligence', 'licensing', 'agreement', 'litigation'] },
    { domain: 'client', keywords: ['client onboarding', 'customer support', 'support ticket', 'customer complaint', 'service request', 'account management', 'crm', 'escalation'] },
    { domain: 'operations', keywords: ['operations', 'sop', 'logistics', 'supply chain', 'inventory', 'fulfil', 'warehouse', 'dispatch', 'shipment', 'field service', 'maintenance', 'facility'] },
    { domain: 'data', keywords: ['report', 'analysis', 'database', 'query', 'metric', 'kpi', 'dashboard', 'data'] },
];

// ── LLM analysis ──────────────────────────────────────────────────────────────

const ANALYSIS_SYSTEM = `You are a task context analyzer for an enterprise workflow platform. Given a task title and description, extract structured context that will guide workflow design.

Return ONLY a JSON object — no prose, no markdown fences — with exactly this structure:
{
  "domain": "<one of: financial|hr|data|content|tech|legal|client|operations|general>",
  "reasoning": "<one sentence explaining the domain choice>",
  "intent": "<one sentence: what is this task actually trying to accomplish>",
  "entities": [
    { "name": "<string>", "type": "<person|team|system|document|data|process|external_party>", "role": "<what role does this entity play>" }
  ],
  "relationships": [
    { "from": "<entity name>", "to": "<entity name>", "relationship": "<verb phrase describing the relationship>" }
  ],
  "communityContext": "<what organizational community, team, or domain does this task serve>",
  "governanceFlags": ["<specific, actionable control or compliance requirement implied by this task>"],
  "confidence": <0.0 to 1.0>
}

Rules:
- entities: extract all significant actors, systems, documents, and data sources mentioned or clearly implied.
- relationships: must reference names from the entities array. Omit if none can be inferred.
- governanceFlags: specific requirements like "Maker-checker approval required" or "PII data — GDPR applies". Max 4.
- confidence: 0.9+ if domain is unambiguous; 0.6–0.8 if inferred from context; below 0.6 if genuinely uncertain.
- Return [] for arrays that have no entries. Never omit a key.`;

interface LlmAnalysis {
    domain: string;
    reasoning: string;
    intent: string;
    entities: Array<{ name: string; type: string; role: string }>;
    relationships: Array<{ from: string; to: string; relationship: string }>;
    communityContext: string;
    governanceFlags: string[];
    confidence: number;
}

async function resolveOrgProvider(orgId: string) {
    try {
        const config = await prisma.agentProviderConfig.findFirst({
            where: { orgId, enabled: true },
            orderBy: { providerKey: 'asc' },
        });
        if (!config) return null;
        const vault = new TenantSecretVaultService();
        const pk = (config.providerKey as string).toLowerCase();
        const secretRef = (config.secretReference as string | null) || defaultProviderAuthReference(pk);
        if (!secretRef) return null;
        const resolved = await vault.resolveSecret(orgId, secretRef);
        if (!resolved?.value) return null;
        return {
            provider: createAgentProvider(
                pk,
                resolved.value,
                (config.settings ?? {}) as Record<string, unknown>,
            ),
            model: (config.model as string | null) || defaultProviderModel(pk),
            settings: (config.settings ?? {}) as Record<string, unknown>,
            providerKey: pk,
        };
    } catch {
        return null;
    }
}

function parseJsonResponse(text: string): unknown {
    // Try direct parse first (LLM returned clean JSON)
    try {
        return JSON.parse(text.trim());
    } catch {
        // Extract the outermost { ... } block — handles fenced and prefixed responses
        const start = text.indexOf('{');
        const end   = text.lastIndexOf('}');
        if (start !== -1 && end > start) {
            return JSON.parse(text.slice(start, end + 1));
        }
        throw new SyntaxError('No JSON object found in LLM response');
    }
}

async function analyzeWithLlm(orgId: string, taskTitle: string, taskDescription: string): Promise<LlmAnalysis | null> {
    const resolved = await resolveOrgProvider(orgId);
    if (!resolved) return null;

    const { provider, model, providerKey, settings } = resolved;
    const userMessage = `Task title: ${taskTitle}\nDescription: ${taskDescription || '(none provided)'}`;

    const runInput: AgentRunInput = {
        runId: randomUUID(),
        orgId,
        taskId: 'analyze-task-context',
        agentRole: 'DOER',
        sessionKey: randomUUID(),
        prompt: userMessage,
        systemPrompt: ANALYSIS_SYSTEM,
        capabilities: [],
        providerConfig: { providerKey, model, settings },
        messages: [{ role: 'user', content: [{ type: 'text', text: userMessage }] }],
    };

    const parts: string[] = [];
    try {
        for await (const event of provider.run(runInput)) {
            if (event.type === 'text_delta') parts.push(event.text);
            if (event.type === 'error') return null;
        }
        const result = parseJsonResponse(parts.join('')) as LlmAnalysis;
        if (!result?.domain || !DOMAIN_PATTERNS[result.domain]) return null;
        return result;
    } catch {
        return null;
    }
}

function classifyByKeywords(text: string): string {
    let best = 'general';
    let bestScore = 0;
    for (const { domain, keywords } of DOMAIN_KEYWORDS) {
        const score = keywords.filter((kw) => text.includes(kw)).length;
        if (score > bestScore) { bestScore = score; best = domain; }
    }
    return best;
}

// ── Capability registration ───────────────────────────────────────────────────

registerCapability(
    {
        name: CAPABILITY_NAMES.ANALYZE_TASK_CONTEXT,
        description:
            'Analyzes the task title and description using the configured LLM to extract domain classification, ' +
            'entities, relationships, community context, and governance requirements. ' +
            'Returns domain best practices and a probe question set grounded in what the task actually involves. ' +
            'Call this at the start of every workflow design conversation.',
        inputSchema: {
            type: 'object',
            properties: {
                taskTitle: { type: 'string', description: 'The task title.' },
                taskDescription: { type: 'string', description: 'The task description or narration. Include all available context.' },
            },
            required: ['taskTitle'],
            additionalProperties: false,
        },
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'workflow',
    },
    async (call) => {
        const { taskTitle, taskDescription = '' } = call.input as { taskTitle: string; taskDescription?: string };

        const llm = await analyzeWithLlm(call.orgId, taskTitle, taskDescription);

        let domain: string;
        let analysisExtras: Omit<LlmAnalysis, 'domain'> | undefined;

        if (llm) {
            domain = llm.domain;
            analysisExtras = {
                reasoning: llm.reasoning,
                intent: llm.intent,
                entities: llm.entities,
                relationships: llm.relationships,
                communityContext: llm.communityContext,
                governanceFlags: llm.governanceFlags,
                confidence: llm.confidence,
            };
        } else {
            // Degraded mode: keyword fallback when no LLM provider is configured
            domain = classifyByKeywords(`${taskTitle} ${taskDescription}`.toLowerCase());
        }

        const pattern = DOMAIN_PATTERNS[domain] ?? DOMAIN_PATTERNS.general;

        return ok({
            domain,
            patternName: pattern.name,
            patternDescription: pattern.description,
            keyPrinciples: pattern.keyPrinciples,
            recommendedSteps: pattern.recommendedSteps,
            commonPitfalls: pattern.commonPitfalls,
            suggestedProbeQuestions: pattern.probeQuestions,
            ...(analysisExtras ?? {}),
            analysisMethod: llm ? 'llm' : 'keyword_fallback',
            note: 'Domain best practices — adapt to the Doer\'s specific context through targeted questions.',
        });
    },
);
