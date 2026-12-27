import { createHash } from 'node:crypto';
import { CAPABILITY_NAMES } from '../constants.js';
import type {
    AgentCapabilityResult,
    AgentErrorCategory,
    AgentErrorDiagnostic,
    AgentErrorStage,
} from '../capabilities/capability.types.js';
import type { AgentRunInput } from '../types.js';
import type { AgentProvider } from './agent-provider.js';

const MAX_SUMMARY_CHARS = 320;
const MAX_ROOT_CAUSE_CHARS = 900;
const MAX_EVIDENCE_CHARS = 2_000;
function isSecretKey(key: string): boolean {
    const normalized = key
        .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
        .replace(/[-\s]+/g, '_')
        .toLowerCase();
    return normalized === 'token'
        || normalized.endsWith('_token')
        || normalized === 'authorization'
        || normalized.endsWith('_authorization')
        || normalized === 'cookie'
        || normalized.endsWith('_cookie')
        || normalized === 'password'
        || normalized.endsWith('_password')
        || normalized === 'secret'
        || normalized.endsWith('_secret')
        || normalized === 'api_key'
        || normalized.endsWith('_api_key');
}

export function redactAgentText(value: string): string {
    return value
        .replace(/\bBearer\s+[A-Za-z0-9._~+\/-]+=*/gi, 'Bearer [REDACTED]')
        .replace(/\bsk-(?:ant-)?[A-Za-z0-9_-]{12,}\b/g, '[REDACTED_API_KEY]')
        .replace(/((?:api[-_]?key|password|secret|token)\s*[=:]\s*)[^\s,;]+/gi, '$1[REDACTED]');
}

export function redactAgentValue(value: unknown, depth = 0): unknown {
    if (depth > 8) return '[MAX_DEPTH]';
    if (typeof value === 'string') return redactAgentText(value);
    if (Array.isArray(value)) return value.map((item) => redactAgentValue(item, depth + 1));
    if (!value || typeof value !== 'object') return value;
    return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
        key,
        isSecretKey(key) ? '[REDACTED]' : redactAgentValue(entry, depth + 1),
    ]));
}

export function describeUnknownError(error: unknown): string {
    if (error instanceof Error) {
        const code = (error as Error & { code?: unknown }).code;
        const prefix = typeof code === 'string' || typeof code === 'number' ? `${error.name} ${code}` : error.name;
        return redactAgentText(`${prefix}: ${error.message}`);
    }
    return redactAgentText(String(error));
}

function compactText(value: string, maxChars: number): string {
    const normalized = redactAgentText(value).replace(/\r\n/g, '\n').trim();
    if (normalized.length <= maxChars) return normalized;
    const marker = '\n[…diagnostic evidence omitted…]\n';
    const available = Math.max(0, maxChars - marker.length);
    const head = Math.floor(available * 0.35);
    return `${normalized.slice(0, head)}${marker}${normalized.slice(-(available - head))}`;
}

function extractRootCause(message: string): string {
    const lines = redactAgentText(message)
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter((line) => line && !/^Recovery:/i.test(line) && !/^(stderr|stdout):?$/i.test(line));
    const decisive = [...lines].reverse().find((line) =>
        /(?:Error|Exception|ENOENT|EACCES|ECONN|timed?\s*out|not found|missing|unavailable|failed)/i.test(line),
    );
    return compactText(decisive ?? lines.at(-1) ?? 'Capability execution failed.', MAX_ROOT_CAUSE_CHARS);
}

function classifyError(code: string, message: string): AgentErrorCategory {
    const source = `${code} ${message}`.toLowerCase();
    if (/timeout|timed out|abort/.test(source)) return 'TIMEOUT';
    if (/modulenotfound|module.*not found|no module named|dependency|package|importerror/.test(source)) return 'DEPENDENCY';
    if (/\beconn|\benotfound|\bdns\b|network|socket|http 5\d\d/.test(source)) return 'NETWORK';
    if (/unauthor|forbidden|credential|api key|http 401|http 403/.test(source)) return 'AUTHENTICATION';
    if (/permission|eacces|eperm/.test(source)) return 'PERMISSION';
    if (/invalid_input|validation|schema|required field/.test(source)) return 'INPUT';
    if (/conflict|not claimable|not ready|already/.test(source)) return 'CONFLICT';
    if (/provider|model|rate limit|overloaded/.test(source)) return 'PROVIDER';
    if (/enoent|io_error|file|directory|path/.test(source)) return 'IO';
    if (/environment|runtime|executable|toolset/.test(source)) return 'ENVIRONMENT';
    if (/validation|reconcile|mismatch/.test(source)) return 'VALIDATION';
    return 'UNKNOWN';
}

function parseErrorReasonerDecision(text: string): Partial<Pick<AgentErrorDiagnostic, 'category' | 'rootCause' | 'summary' | 'retryable' | 'externalStateUnknown'>> | null {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const value = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
        const decision: Partial<Pick<AgentErrorDiagnostic, 'category' | 'rootCause' | 'summary' | 'retryable' | 'externalStateUnknown'>> = {};
        if ([
            'TIMEOUT',
            'DEPENDENCY',
            'NETWORK',
            'AUTHENTICATION',
            'PERMISSION',
            'INPUT',
            'CONFLICT',
            'PROVIDER',
            'IO',
            'ENVIRONMENT',
            'VALIDATION',
            'UNKNOWN',
        ].includes(String(value.category))) {
            decision.category = value.category as AgentErrorCategory;
        }
        if (typeof value.rootCause === 'string' && value.rootCause.trim()) {
            decision.rootCause = compactText(value.rootCause, MAX_ROOT_CAUSE_CHARS);
        }
        if (typeof value.summary === 'string' && value.summary.trim()) {
            decision.summary = compactText(value.summary, MAX_SUMMARY_CHARS);
        }
        if (typeof value.retryable === 'boolean') decision.retryable = value.retryable;
        if (typeof value.externalStateUnknown === 'boolean') decision.externalStateUnknown = value.externalStateUnknown;
        return Object.keys(decision).length > 0 ? decision : null;
    } catch {
        return null;
    }
}

export async function refineAgentDiagnosticWithReasoner(
    provider: AgentProvider,
    input: Pick<AgentRunInput, 'runId' | 'orgId' | 'taskId' | 'agentRole' | 'sessionKey' | 'providerConfig'>,
    diagnostic: AgentErrorDiagnostic,
    context: {
        safeMessage?: string | null;
        evidence?: string | null;
        capabilityInput?: Record<string, unknown>;
    } = {},
): Promise<AgentErrorDiagnostic> {
    const prompt = [
        'Reason about this failed LENS tool result using the real error evidence.',
        'Do not classify by keyword matching. Identify what actually broke, why, and whether retry is sensible.',
        'Do not hide the original error. If unsure, keep category UNKNOWN and preserve the concrete cause.',
        '',
        `Tool: ${diagnostic.capabilityName ?? '(unknown)'}`,
        `Code: ${diagnostic.code}`,
        `Fallback category: ${diagnostic.category}`,
        `Fallback cause: ${diagnostic.rootCause}`,
        `Safe message: ${context.safeMessage ?? '(none)'}`,
        `Tool input: ${compactText(JSON.stringify(redactAgentValue(context.capabilityInput ?? {})), 1_500)}`,
        `Evidence: ${compactText(context.evidence ?? diagnostic.evidencePreview ?? diagnostic.rootCause, MAX_EVIDENCE_CHARS)}`,
        '',
        'Categories: TIMEOUT, DEPENDENCY, NETWORK, AUTHENTICATION, PERMISSION, INPUT, CONFLICT, PROVIDER, IO, ENVIRONMENT, VALIDATION, UNKNOWN.',
        'Return JSON only:',
        '{"category":"CATEGORY","rootCause":"specific concrete cause","summary":"short user-visible summary","retryable":boolean,"externalStateUnknown":boolean}',
    ].join('\n');
    let streamedText = '';
    let doneText = '';
    try {
        for await (const event of provider.run({
            runId: `${input.runId}:error-reasoner:${diagnostic.toolCallId ?? diagnostic.fingerprint}`,
            orgId: input.orgId,
            taskId: input.taskId,
            agentRole: input.agentRole,
            sessionKey: input.sessionKey,
            prompt,
            systemPrompt: 'You are the LENS tool-error reasoner. Do not call tools. Return only the requested JSON.',
            capabilities: [],
            providerConfig: input.providerConfig,
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            maxToolTurns: 0,
            metadata: undefined,
        })) {
            if (event.type === 'text_delta') streamedText += event.text;
            if (event.type === 'done') doneText = event.response?.text ?? '';
        }
    } catch {
        return diagnostic;
    }
    const decision = parseErrorReasonerDecision(streamedText.trim() || doneText.trim());
    if (!decision) return diagnostic;
    return {
        ...diagnostic,
        category: decision.category ?? diagnostic.category,
        rootCause: decision.rootCause ?? diagnostic.rootCause,
        summary: decision.summary ?? diagnostic.summary,
        retryable: decision.retryable ?? diagnostic.retryable,
        externalStateUnknown: decision.externalStateUnknown ?? diagnostic.externalStateUnknown,
    };
}

export function errorStageForCapability(capabilityName?: string): AgentErrorStage {
    if (capabilityName === CAPABILITY_NAMES.LIST_SHARED_FILES) return 'FILE_ACCESS';
    if (capabilityName === CAPABILITY_NAMES.DISCOVER_CAPABILITIES || capabilityName === CAPABILITY_NAMES.SKILL_VIEW) {
        return 'TOOL_DISCOVERY';
    }
    if (capabilityName?.startsWith('validate_')) return 'VERIFICATION';
    return 'TOOL_EXECUTION';
}

export interface GroundAgentErrorContext {
    capabilityName?: string;
    toolCallId?: string;
    turnIndex?: number;
    attempt?: number;
    stage?: AgentErrorStage;
    externalStateUnknown?: boolean;
    evidence?: string;
}

export function groundAgentErrorResult(
    result: AgentCapabilityResult,
    context: GroundAgentErrorContext = {},
): AgentCapabilityResult {
    if (result.ok) return result;
    const message = result.safeMessage ?? result.error?.message ?? 'Capability execution failed.';
    const code = result.error?.code ?? result.diagnostic?.code ?? 'EXECUTION_ERROR';
    const rootCause = result.diagnostic?.rootCause ?? extractRootCause(message);
    const capabilityName = context.capabilityName ?? result.diagnostic?.capabilityName;
    const stage = context.stage ?? result.diagnostic?.stage ?? errorStageForCapability(capabilityName);
    const retryable = result.error?.retryable ?? result.diagnostic?.retryable ?? false;
    const stateChanged = result.stateChanged ?? result.diagnostic?.stateChanged ?? false;
    const externalStateUnknown = context.externalStateUnknown
        ?? result.diagnostic?.externalStateUnknown
        ?? false;
    const fingerprint = createHash('sha256')
        .update([code, capabilityName ?? '', stage, rootCause].join('|'))
        .digest('hex')
        .slice(0, 16);
    const summary = compactText(message.split(/\r?\n/)[0] ?? message, MAX_SUMMARY_CHARS);
    const evidence = context.evidence ?? result.diagnostic?.evidencePreview ?? message;
    const toolCallId = context.toolCallId ?? result.diagnostic?.toolCallId;
    const turnIndex = context.turnIndex ?? result.diagnostic?.turnIndex;
    const attempt = context.attempt ?? result.diagnostic?.attempt;
    const diagnostic: AgentErrorDiagnostic = {
        schemaVersion: 1,
        code,
        category: classifyError(code, message),
        stage,
        ...(capabilityName ? { capabilityName } : {}),
        ...(toolCallId ? { toolCallId } : {}),
        ...(turnIndex !== undefined ? { turnIndex } : {}),
        ...(attempt !== undefined ? { attempt } : {}),
        summary,
        rootCause,
        evidencePreview: compactText(evidence, MAX_EVIDENCE_CHARS),
        retryable,
        stateChanged,
        externalStateUnknown,
        fingerprint,
        ...(result.diagnostic?.diagnosticRef ? { diagnosticRef: result.diagnostic.diagnosticRef } : {}),
        occurredAt: result.diagnostic?.occurredAt ?? new Date().toISOString(),
    };
    return { ...result, diagnostic };
}

export function formatAgentErrorForLlm(diagnostic: AgentErrorDiagnostic): string {
    return [
        'ERROR',
        `Code: ${diagnostic.code}`,
        `Category: ${diagnostic.category}`,
        `Stage: ${diagnostic.stage}`,
        diagnostic.capabilityName ? `Tool: ${diagnostic.capabilityName}` : null,
        diagnostic.attempt ? `Attempt: ${diagnostic.attempt}` : null,
        `Cause: ${diagnostic.rootCause}`,
        diagnostic.evidencePreview && diagnostic.evidencePreview !== diagnostic.rootCause
            ? `Evidence: ${diagnostic.evidencePreview}`
            : null,
        `Retryable: ${diagnostic.retryable ? 'yes' : 'no'}`,
        `State changed: ${diagnostic.stateChanged ? 'yes' : 'no'}`,
        `External state uncertain: ${diagnostic.externalStateUnknown ? 'yes' : 'no'}`,
        `Fingerprint: ${diagnostic.fingerprint}`,
        diagnostic.diagnosticRef ? `Diagnostic: ccr:${diagnostic.diagnosticRef}` : null,
    ].filter(Boolean).join('\n');
}
