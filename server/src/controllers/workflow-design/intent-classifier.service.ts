import { SkillService } from '../../services/skill.service.js';
import type { AgentProvider } from '../../agents/cognition/agent-provider.js';
import type { AgentLoopProgressState, AgentRunInput } from '../../agents/types.js';
import type { TaskContext } from './workflow-chat-provider.service.js';

export interface RetrievedUserIntent {
    scope: 'bounded' | 'workflow';
    requestKind: 'EXECUTE' | 'INQUIRE' | 'REVISE' | 'CONTROL';
    targetsActiveStep: boolean;
    isContinuation: boolean;
    cadence: 'PAUSE_AFTER_EACH_STEP' | 'CONTINUOUS' | 'INHERIT';
    restartRequested: boolean;
    needsToolOrSkill: boolean;
    rootRequest: string;
    reasoningSummary: string;
}

export type FlowReasonerDecision = Partial<RetrievedUserIntent>;

export interface SkillReasonerDecision {
    selectedSkillNames: string[];
    reasoningSummary: string;
}

export function parseRetrievedUserIntent(text: string): RetrievedUserIntent | null {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const value = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
        if (value.scope !== 'bounded' && value.scope !== 'workflow') return null;
        if (!['EXECUTE', 'INQUIRE', 'REVISE', 'CONTROL'].includes(String(value.requestKind))) return null;
        if (
            value.cadence !== 'PAUSE_AFTER_EACH_STEP'
            && value.cadence !== 'CONTINUOUS'
            && value.cadence !== 'INHERIT'
        ) return null;
        return {
            scope: value.scope,
            requestKind: value.requestKind as RetrievedUserIntent['requestKind'],
            targetsActiveStep: value.targetsActiveStep === true,
            isContinuation: value.isContinuation === true,
            cadence: value.cadence,
            restartRequested: value.restartRequested === true,
            needsToolOrSkill: value.needsToolOrSkill === true,
            rootRequest: typeof value.rootRequest === 'string' ? value.rootRequest.trim().slice(0, 4_000) : '',
            reasoningSummary: typeof value.reasoningSummary === 'string'
                ? value.reasoningSummary.trim().slice(0, 1_000)
                : '',
        };
    } catch {
        return null;
    }
}

function fallbackRequestKindCategory(message: string, hasActiveStep: boolean): RetrievedUserIntent['requestKind'] {
    const normalized = message.trim().toLowerCase();
    if (hasActiveStep && /^(?:ok(?:ay)?|yes|continue|proceed|go ahead|next|do it)[.!]*$/.test(normalized)) {
        return 'EXECUTE';
    }
    if (/\b(?:run|execute|complete|create|generate|fix|update|reconcile|validate|continue|proceed|resume|restart|start)\b/.test(normalized)) {
        return 'EXECUTE';
    }
    if (/^(?:why|what|how|when|where|who|explain|show|list|tell)\b/.test(normalized) || normalized.endsWith('?')) {
        return 'INQUIRE';
    }
    return 'CONTROL';
}

function fallbackScopeCategory(message: string): RetrievedUserIntent['scope'] {
    const normalized = message.trim().toLowerCase();
    if (/\b(?:reclaim|redo|reopen|restart|start over|fresh run)\b/.test(normalized)) return 'workflow';
    if (/\b(?:continue|resume|complete|finish)\s+(?:the\s+)?(?:workflow|task|remaining steps)\b/.test(normalized)) return 'workflow';
    return 'bounded';
}

function fallbackStepTargetCategory(message: string, hasActiveStep: boolean): boolean {
    if (!hasActiveStep) return false;
    const normalized = message.trim().toLowerCase();
    return /^(?:ok(?:ay)?|yes|continue|proceed|go ahead|next|do it)[.!]*$/.test(normalized)
        || /\b(?:current|active|next)?\s*step\s*(?:\d+)?\b/.test(normalized)
        || /\b(?:continue|resume|complete)\s+(?:the\s+)?(?:workflow|task)\b/.test(normalized);
}

function fallbackContinuationCategory(message: string, hasActiveStep: boolean): boolean {
    const normalized = message.trim().toLowerCase();
    return hasActiveStep && (
        /^(?:ok(?:ay)?|yes|continue|proceed|go ahead|next|do it)[.!]*$/.test(normalized)
        || /\b(?:continue|resume|complete|finish)\b/.test(normalized)
    );
}

function fallbackRestartCategory(message: string): boolean {
    return /\b(?:reclaim|redo|reopen|restart|start over|fresh run)\b/i.test(message);
}

function fallbackNeedsToolOrSkillCategory(message: string, requestKind: RetrievedUserIntent['requestKind']): boolean {
    if (requestKind === 'EXECUTE' || requestKind === 'REVISE') return true;
    const normalized = message.trim().toLowerCase();
    return /\b(?:check|inspect|read|search|find|open|log|file|diff|status|deploy|commit|push|run|test|fix|create|update|validate|generate)\b/.test(normalized);
}

function fallbackCadenceCategory(
    progressState: AgentLoopProgressState,
    originalTaskRequest: string,
): RetrievedUserIntent['cadence'] {
    const originalRequiresStepPause = /\b(?:halt|pause|stop|wait|approval|confirm)\b/i.test(originalTaskRequest)
        && /\b(?:after(?:\s+the)?(?:\s+completion\s+of)?\s+(?:each|every)\s+step|between(?:\s+the)?\s+steps|before(?:\s+starting)?\s+the\s+next\s+step)\b/i.test(originalTaskRequest);
    return progressState.pauseAfterEachStep || originalRequiresStepPause
        ? 'PAUSE_AFTER_EACH_STEP'
        : 'INHERIT';
}

export function buildFallbackFlowDecision(
    latestUserMessage: string,
    hasActiveStep: boolean,
    originalTaskRequest: string,
    progressState: AgentLoopProgressState,
    existingObjective: string | null | undefined,
): RetrievedUserIntent {
    const isContinuation = fallbackContinuationCategory(latestUserMessage, hasActiveStep);
    const requestKind = fallbackRequestKindCategory(latestUserMessage, hasActiveStep);
    return {
        scope: fallbackScopeCategory(latestUserMessage),
        requestKind,
        targetsActiveStep: fallbackStepTargetCategory(latestUserMessage, hasActiveStep),
        isContinuation,
        cadence: fallbackCadenceCategory(progressState, originalTaskRequest),
        restartRequested: fallbackRestartCategory(latestUserMessage),
        needsToolOrSkill: fallbackNeedsToolOrSkillCategory(latestUserMessage, requestKind),
        rootRequest: isContinuation && existingObjective ? existingObjective : latestUserMessage,
        reasoningSummary: 'Fallback flow decision from deterministic checks because LLM flow reasoning was unavailable or invalid.',
    };
}

function resolveRequestKindCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): RetrievedUserIntent['requestKind'] {
    return llmDecision?.requestKind ?? fallbackDecision.requestKind;
}

function resolveScopeCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): RetrievedUserIntent['scope'] {
    return llmDecision?.scope ?? fallbackDecision.scope;
}

function resolveStepTargetCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): boolean {
    return typeof llmDecision?.targetsActiveStep === 'boolean'
        ? llmDecision.targetsActiveStep
        : fallbackDecision.targetsActiveStep;
}

function resolveContinuationCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): boolean {
    return typeof llmDecision?.isContinuation === 'boolean'
        ? llmDecision.isContinuation
        : fallbackDecision.isContinuation;
}

function resolveCadenceCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): RetrievedUserIntent['cadence'] {
    return llmDecision?.cadence ?? fallbackDecision.cadence;
}

function resolveRestartCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): boolean {
    return typeof llmDecision?.restartRequested === 'boolean'
        ? llmDecision.restartRequested
        : fallbackDecision.restartRequested;
}

function resolveToolOrSkillNeedCategory(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): boolean {
    return typeof llmDecision?.needsToolOrSkill === 'boolean'
        ? llmDecision.needsToolOrSkill
        : fallbackDecision.needsToolOrSkill;
}

export function mergeFlowReasonerDecision(
    llmDecision: FlowReasonerDecision | null,
    fallbackDecision: RetrievedUserIntent,
): RetrievedUserIntent {
    const rootRequest = typeof llmDecision?.rootRequest === 'string' && llmDecision.rootRequest.trim()
        ? llmDecision.rootRequest.trim().slice(0, 4_000)
        : fallbackDecision.rootRequest;
    const reasoningSummary = typeof llmDecision?.reasoningSummary === 'string' && llmDecision.reasoningSummary.trim()
        ? llmDecision.reasoningSummary.trim().slice(0, 1_000)
        : fallbackDecision.reasoningSummary;
    return {
        scope: resolveScopeCategory(llmDecision, fallbackDecision),
        requestKind: resolveRequestKindCategory(llmDecision, fallbackDecision),
        targetsActiveStep: resolveStepTargetCategory(llmDecision, fallbackDecision),
        isContinuation: resolveContinuationCategory(llmDecision, fallbackDecision),
        cadence: resolveCadenceCategory(llmDecision, fallbackDecision),
        restartRequested: resolveRestartCategory(llmDecision, fallbackDecision),
        needsToolOrSkill: resolveToolOrSkillNeedCategory(llmDecision, fallbackDecision),
        rootRequest,
        reasoningSummary,
    };
}

export function parseSkillReasonerDecision(text: string, validSkillNames: Set<string>): SkillReasonerDecision | null {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start < 0 || end <= start) return null;
    try {
        const value = JSON.parse(text.slice(start, end + 1)) as Record<string, unknown>;
        if (!Array.isArray(value.selectedSkillNames)) return null;
        const selectedSkillNames = value.selectedSkillNames
            .filter((entry): entry is string => typeof entry === 'string')
            .map((entry) => entry.trim())
            .filter((entry, index, arr) => validSkillNames.has(entry) && arr.indexOf(entry) === index)
            .slice(0, 40);
        return {
            selectedSkillNames,
            reasoningSummary: typeof value.reasoningSummary === 'string'
                ? value.reasoningSummary.trim().slice(0, 1_000)
                : '',
        };
    } catch {
        return null;
    }
}

export function buildSkillIndexBlock(
    skills: Array<{ name: string; description: string }>,
    selectedSkillNames: string[],
    source: 'llm-reasoner',
    reasoningSummary: string,
): string {
    const selected = selectedSkillNames
        .flatMap((name) => skills.find((skill) => skill.name === name) ?? [])
        .map((skill) => `  - ${skill.name}: ${skill.description}`)
        .join('\n');
    if (!selected) return '';
    const safeReasoning = reasoningSummary ? `\nReasoning: ${reasoningSummary}` : '';
    return `<available_skills source="${source}" total="${skills.length}" shown="${selectedSkillNames.length}">\n${selected}\n</available_skills>${safeReasoning}\nUse skill_view with the exact skill name before relying on a skill body.`;
}

export async function retrieveRelevantSkills(
    provider: AgentProvider,
    input: AgentRunInput,
    orgId: string | undefined,
    query: string,
    taskContext: TaskContext | null,
    cachedSelection?: string[] | null,
): Promise<{ block: string; selectedSkillNames: string[] | null }> {
    const skills = (await SkillService.listSkills(orgId)).filter((skill) => skill.state === 'active');
    if (skills.length === 0) return { block: '', selectedSkillNames: null };

    if (cachedSelection && cachedSelection.length > 0) {
        const validNow = new Set(skills.map((skill) => skill.name));
        const stillValid = cachedSelection.filter((name) => validNow.has(name));
        if (stillValid.length > 0) {
            return {
                block: buildSkillIndexBlock(skills, stillValid, 'llm-reasoner', 'Reused from earlier selection this task.'),
                selectedSkillNames: stillValid,
            };
        }
    }
    const validSkillNames = new Set(skills.map((skill) => skill.name));
    const catalog = skills
        .map((skill) => `- ${skill.name}: ${skill.description}`)
        .join('\n');
    const prompt = [
        'Reason about which LENS skills should be visible to the agent for the current request.',
        'Do not score by keyword regex. Use the task intent, file types, domain, role, and requested deliverables.',
        'Select only skills whose body the agent may need to inspect with skill_view before acting.',
        'If a skill is plausibly required for correctness, include it. Do not hide domain skills merely because wording differs.',
        '',
        `Latest/task query: ${query || '(none)'}`,
        `Task title: ${taskContext?.title ?? '(none)'}`,
        `Task description: ${(taskContext?.description ?? '').slice(0, 1_500) || '(none)'}`,
        `Original instructions: ${(taskContext?.narration ?? '').slice(0, 3_000) || '(none)'}`,
        `Next runnable step: ${taskContext?.nextRunnableStep ?? '(none)'}`,
        '',
        'Skill catalog:',
        catalog,
        '',
        'Return JSON only:',
        '{"selectedSkillNames":["exact-skill-name"],"reasoningSummary":"string"}',
    ].join('\n');
    let streamedText = '';
    let doneText = '';
    try {
        for await (const event of provider.run({
            ...input,
            runId: `${input.runId}:skill-reasoner`,
            prompt,
            systemPrompt: 'You are the LENS skill visibility reasoner. Do not call tools. Return only the requested JSON.',
            capabilities: [],
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            maxToolTurns: 0,
            metadata: undefined,
        })) {
            if (event.type === 'text_delta') streamedText += event.text;
            if (event.type === 'done') doneText = event.response?.text ?? '';
        }
    } catch {
        return { block: await SkillService.buildRelevantIndexPrompt(orgId, query), selectedSkillNames: null };
    }
    const decision = parseSkillReasonerDecision(streamedText.trim() || doneText.trim(), validSkillNames);
    if (!decision) {
        return { block: await SkillService.buildRelevantIndexPrompt(orgId, query), selectedSkillNames: null };
    }
    return {
        block: buildSkillIndexBlock(skills, decision.selectedSkillNames, 'llm-reasoner', decision.reasoningSummary),
        selectedSkillNames: decision.selectedSkillNames,
    };
}

export async function retrieveUserIntent(
    provider: AgentProvider,
    input: AgentRunInput,
    latestUserMessage: string,
    taskContext: TaskContext | null,
    progressState: AgentLoopProgressState,
    lastAssistantMessage: string,
): Promise<RetrievedUserIntent> {
    const originalTaskRequest = (taskContext?.narration ?? taskContext?.description ?? '(none)').slice(0, 4_000);
    const hasActiveStep = Boolean(taskContext?.nextRunnableStep ?? progressState.activeWorkflowStep);
    const fallbackDecision = buildFallbackFlowDecision(
        latestUserMessage,
        hasActiveStep,
        originalTaskRequest,
        progressState,
        progressState.workflowObjective,
    );

    const prompt = [
        'Reason about LENS agent flow control from the latest user message and grounded runtime context.',
        'The latest message is authoritative when it conflicts with prior context.',
        'Do not use keyword matching. Decide the flow from the user intent, task state, and workflow obligations.',
        'Runtime must block only for real tool, role, network, storage, or compute/resource limits. This decision only classifies flow.',
        '',
        `Latest user message: ${latestUserMessage}`,
        `Agent's immediately preceding message (if any): ${lastAssistantMessage || '(none)'}`,
        `Existing workflow objective: ${progressState.workflowObjective ?? '(none)'}`,
        `Existing pause-after-step cadence: ${Boolean(progressState.pauseAfterEachStep)}`,
        `Task title: ${taskContext?.title ?? '(no task)'}`,
        `Original task request/instructions: ${originalTaskRequest}`,
        `Active step: ${taskContext?.nextRunnableStep ?? progressState.activeWorkflowStep ?? '(none)'}`,
        `Workflow steps: ${JSON.stringify(taskContext?.steps ?? progressState.workflowStepStatuses ?? [])}`,
        '',
        'Entity rules:',
        '- scope=bounded when the user asks for one inspection, answer, report, correction, or named step only.',
        '- scope=workflow when the user asks to execute or finish multiple/current/remaining workflow steps.',
        '- requestKind=EXECUTE for an instruction to perform work, including a named step and a terse acknowledgement that continues an active step.',
        '- requestKind=INQUIRE for a read-only question or explanation; it must not acquire a workflow completion boundary.',
        '- requestKind=REVISE when changing the workflow design rather than executing it. requestKind=CONTROL for pause, stop, hold, or cancellation instructions.',
        '- targetsActiveStep=true only when the request performs the named/current workflow step or a terse acknowledgement continues that active step. Keep it false for unrelated side requests.',
        '- isContinuation=true when the message continues a previously established objective instead of replacing it.',
        '- cadence=PAUSE_AFTER_EACH_STEP when the latest message, original task instructions, or durable cadence requires a halt, pause, report, approval, or wait after every step.',
        '- cadence=CONTINUOUS only when the user explicitly asks to proceed across steps without waiting.',
        '- cadence=INHERIT only when neither the original task instructions nor durable state establishes a cadence and the latest message does not change it.',
        '- restartRequested=true only when the user is asking to reclaim/reopen/restart/redo the workflow from the beginning. If the user asks to continue leftovers, use false.',
        '- needsToolOrSkill=true only when answering the latest request requires tool execution, file/log/data inspection, skill body retrieval, task mutation, or workflow execution. Use false for conversational answers that can be answered from provided context.',
        '- rootRequest must preserve the user objective and stopping condition in plain language. For a terse continuation, restate the existing objective and cadence.',
        '- reasoningSummary must name the grounded reason for the classification, not a keyword.',
        '',
        'Return JSON only:',
        '{"scope":"bounded|workflow","requestKind":"EXECUTE|INQUIRE|REVISE|CONTROL","targetsActiveStep":boolean,"isContinuation":boolean,"cadence":"PAUSE_AFTER_EACH_STEP|CONTINUOUS|INHERIT","restartRequested":boolean,"needsToolOrSkill":boolean,"rootRequest":"string","reasoningSummary":"string"}',
    ].join('\n');
    let streamedText = '';
    let doneText = '';
    try {
        for await (const event of provider.run({
            ...input,
            runId: `${input.runId}:flow-reasoner`,
            prompt,
            systemPrompt: 'You are the LENS flow reasoner. Do not call tools. Return only the requested JSON.',
            capabilities: [],
            messages: [{ role: 'user', content: [{ type: 'text', text: prompt }] }],
            maxToolTurns: 0,
            metadata: undefined,
        })) {
            if (event.type === 'text_delta') streamedText += event.text;
            if (event.type === 'done') doneText = event.response?.text ?? '';
        }
    } catch {
        return {
            ...fallbackDecision,
            reasoningSummary: 'LLM flow reasoning failed; deterministic category checks were used as fallback.',
        };
    }
    const llmDecision = parseRetrievedUserIntent(streamedText.trim() || doneText.trim());
    if (!llmDecision) {
        return {
            ...fallbackDecision,
            reasoningSummary: 'LLM flow reasoning returned invalid JSON; deterministic category checks were used as fallback.',
        };
    }
    return mergeFlowReasonerDecision(llmDecision, fallbackDecision);
}
