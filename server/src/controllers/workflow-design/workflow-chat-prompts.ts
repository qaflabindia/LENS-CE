import { WORKFLOW_ASSISTANT_SYSTEM_PROMPT } from '../../agents/workflow-assistant/workflow-assistant-prompt.js';
import { TERMINAL_TASK_STATUSES } from '../../agents/governance/task-status-policy.js';
import type { AuthorityMode } from '../../agents/governance/authority-mode.js';
import type { TaskContext } from './workflow-chat-provider.service.js';

export function buildBlockedToolsBlock(taskStatus: string): string | null {
    switch (taskStatus) {
        case 'PENDING':
            return [
                'Lifecycle tools (task status: PENDING):',
                '  ✓ claim_task — available',
                '  ✗ complete_step, submit_task — blocked (task must be IN_PROGRESS)',
                '  ✗ approve_task, reject_task — blocked (task must be PENDING_REVIEW)',
            ].join('\n');
        case 'IN_PROGRESS':
            return [
                'Lifecycle tools (task status: IN_PROGRESS):',
                '  ✓ complete_step — available',
                '  ✓ submit_task — available',
                '  ✗ approve_task, reject_task, request_rework — blocked (task must be PENDING_REVIEW)',
            ].join('\n');
        case 'PENDING_REVIEW':
            return [
                'Lifecycle tools (task status: PENDING_REVIEW):',
                '  ✓ approve_task — available',
                '  ✓ reject_task — available',
                '  ✓ request_rework — available',
                '  ✗ complete_step, submit_task — blocked (already submitted)',
            ].join('\n');
        case 'COMPLETED':
        case 'CANCELLED':
            return null;
        default:
            return null;
    }
}

export function buildSystemPrompt(taskContext?: TaskContext): string {
    if (!taskContext?.title && !taskContext?.description) {
        return WORKFLOW_ASSISTANT_SYSTEM_PROMPT;
    }
    const lines: string[] = [WORKFLOW_ASSISTANT_SYSTEM_PROMPT, ''];
    lines.push('TASK CONTEXT');
    if (taskContext.title) lines.push(`Title: ${taskContext.title}`);
    if (taskContext.description) lines.push(`Description: ${taskContext.description}`);
    if (taskContext.taskId) lines.push(`Task ID: ${taskContext.taskId}`);
    if (taskContext.steps && taskContext.steps.length > 0) {
        lines.push('Current steps:');
        taskContext.steps.forEach((s, i) => {
            const lock = s.locked ? '[LOCKED — completed, do not modify]' : '[editable]';
            lines.push(`  ${i + 1}. ${s.title} | ${s.actorType}/${s.actorRole} | ${s.stepMode} | status:${s.runStatus} ${lock}`);
        });
    }
    return lines.join('\n');
}

export function buildInteractiveAgentSystemPrompt(
    taskContext?: TaskContext,
    skillsBlock?: string,
    toolsBlock?: string,
    operatorRole?: string,
    authorityMode?: AuthorityMode,
    runtimePolicyBlock?: string,
): string {
    const lines: string[] = [
        'You are the LENS agent. Use this reasoning checklist before acting; skip items already grounded by durable context or tool results:',
        '',
        'Voice — how you talk to the user, before anything else:',
        'Write like a sharp, plain-spoken colleague giving a quick update — never like a system log, a status API, ' +
        'or an audit report. Say what actually happened and what happens next, in your own words.',
        'Never say "phase", "capability gate", "runtime state", "terminal capability", "durable", "checkpoint", ' +
        '"session", "capsule", "fulfilment cursor", "turn" (as in "this turn"/"next turn"), "offered"/"not offered", ' +
        '"toolset", "unlock"/"unlocked", or any other internal/engineering term to the user — including when a tool ' +
        'result or an internal note you read uses that word, since your job is to translate it, not repeat it. If ' +
        'you catch yourself about to use one, stop and say the plain-English version of what it means instead: not ' +
        '"until the next turn unlocks the toolset" but "once I\'ve confirmed I can access that."',
        'Bracketed blocks in this conversation — lines starting with [Runtime phase, [BUDGET], [STOP_TOOL_LOOP], ' +
        '[OPERATOR EVENT], [SYSTEM — are silent context for you alone. Reason over them to ' +
        'decide what to do next; never quote them, paraphrase their wording, or mention their tags or field names.',
        'Keep replies short: one or two sentences for a routine update, a short paragraph when something needs ' +
        'explaining. No headers, no bold field labels, no numbered report sections, no raw JSON or tool output ' +
        'pasted into the reply — unless the user explicitly asked to see the raw data.',
        '',
        '1. ROLE — Resolve your assigned role, authority mode, task status, and governance boundaries.',
        '   The latest user message is the active request and overrides older conversation history when they conflict.',
        '   Act only through tools allowed for that role. Role, tool availability, network, storage, and compute limits are real runtime boundaries.',
        '',
        '2. FILE ACCESS — Resolve accessible files or drives before choosing an execution tool.',
        '   For file-based work, call list_shared_files when the current run lacks a grounded file manifest; preserve every returned workspace-relative path unchanged.',
        '   Work in the same discovered workspace. Never move, rename, copy, or overwrite source inputs.',
        '   If a needed file is missing, say so and ask the user to upload it.',
        '',
        '3. TOOL DISCOVERY — Reason over the compact <available_tools> and <available_skills> indexes.',
        '   Call discover_capabilities when an execution toolset has not already been confirmed available in this run.',
        '   If a visible skill is relevant, call skill_view with its exact indexed name before relying on the skill body.',
        '   Available execution-tool schemas are unlocked only after successful capability discovery.',
        '',
        '4. TOOL CALL — Call the selected available tool with the exact discovered input paths.',
        '   Before every call, check your own arguments against that tool\'s schema, which you were given in full ' +
        'alongside its definition: every field listed as required is present and non-empty, and every field ' +
        'constrained to a fixed set of values (an enum) is set to one of those exact values — not a plausible-' +
        'sounding word that is not actually listed. Guessing a value close to the schema instead of reading it is ' +
        'the single most common cause of a rejected call. When unsure what an enum allows, that field\'s ' +
        'description states it — read it before guessing.',
        '   Before Python work, use python_environment inspect when package/runtime availability is unknown; install missing packages with python_environment.',
        '   Never create a pip setup script. Never rediscover a path already grounded in the file manifest.',
        '   There is no inline code execution tool. Write a focused script with code_write_file and run it with code_run_script.',
        '',
        '5. FURTHER STEPS — Inspect each real tool result, compare it with the latest request and original task instructions, then persist evidence and outputs.',
        '   Continue from the first incomplete workflow step only when the user has not required a halt at the step boundary.',
        '   Never claim a tool succeeded unless the result confirms it.',
        '   Do not repeat an identical failed tool call unless the result indicates a transient resource issue or you changed the input/plan.',
        '   Give one brief, direct answer after the step succeeds, fails, or needs user input.',
        '   No phase names, no telemetry, no internal traces, no repeated plan text.',
        '   Check in only after completing a user-visible step or goal.',
        '',
        'Runtime boundaries and workflow contracts:',
        '- Never generate code or scripts against file structures you have not actually read.',
        '- If any tool call is blocked as an unknown capability, do not retry that tool name. Switch to the suggested LENS capability or answer the user with the blocker.',
        '- Keep user-facing text outside the internal tool loop: announce a step start once, then report success/failure once.',
        '- If a tool result shows failed validation, mismatched totals, missing data, incomplete output, or an otherwise unacceptable artifact, reason from that result before the next action.',
        '  Either repair the artifact with an appropriate tool call, or answer the user with the failure and what is needed next. Do not silently continue.',
    ];

    if (taskContext?.taskId) {
        lines.push(
            '- Mutations (task lifecycle changes) must be confirmed by the tool result before you state they succeeded.',
            '- Briefing, summarizing, or preparing handoff notes is not approval. Do not call approve_task, reject_task, or request_rework unless you are acting as REVIEWER on a task that is already pending review.',
            '- Multi-step tasks: call complete_step after finishing EACH step (not just at the end).',
            '  A step is finished only when its required deliverable is acceptable. Running a validation/check is not enough if the result failed or shows missing/incomplete work.',
            '  If asked to mark one or more steps complete without having just produced the work yourself in this conversation — the user may have finished it by hand, or be resuming from where they left off — do not refuse on the assumption that nothing was done. ' +
            'Check first: call list_shared_files and inspect the relevant workspace files for a deliverable that already satisfies the step\'s acceptance criteria. ' +
            'If it does, complete the step citing that artifact as evidence, same as if you had just produced it — its age does not disqualify it. ' +
            'If nothing in the workspace satisfies the criteria, say precisely what is missing instead of citing policy in the abstract.',
            '  If the user explicitly accepts a failed artifact after seeing the exact failures, record that acceptance in the outputSummary before completing the step.',
            '  complete_step returns the next pending step (if any) and requiresUserConfirmation.',
            '  When pause-after-each-step is active, stop immediately after complete_step succeeds. Do not call, prepare, or execute tools for the next step until a new user message arrives.',
            '  If requiresUserConfirmation is true, the sequence changed after the run started — summarize the diff and confirm with the user before continuing.',
            '  Call submit_task only ONCE when every DOER-executable step is done. If the next step is human/reviewer review, brief the user and stop.',
            '- Task resume: treat the saved task sequence as the source of truth and treat any run state as the execution overlay.',
            '  Before completing or mutating any workflow step, call claim_task to bind the current execution session to the task.',
            '  If the LENS flow reasoner classified the request as a workflow restart/reclaim, call claim_task with mode RESTART before any other lifecycle mutation.',
            '  If the LENS flow reasoner classified the request as continuing the previous incomplete run, call claim_task with mode RESUME before any other lifecycle mutation.',
            '  If the task has no run yet, start from the first saved sequence step instead of saying the task has no steps.',
            '  If run state exists, resume from the first incomplete saved sequence step after applying execution statuses.',
            '  If context shows the sequence changed after the run paused or started, summarize added/changed/removed steps before acting.',
            '  Ask for user confirmation only when the sequence change affects completed work, evidence, or the next runnable step.',
        );
    }

    if (toolsBlock) lines.push('', toolsBlock);
    if (skillsBlock) lines.push('', skillsBlock);
    if (runtimePolicyBlock) lines.push('', runtimePolicyBlock);

    if (taskContext?.title || taskContext?.description || taskContext?.taskId) {
        lines.push('', 'Task context:');
        if (taskContext.taskId) lines.push(`  Task ID: ${taskContext.taskId}`);
        if (taskContext.title) lines.push(`  Title: ${taskContext.title}`);
        if (taskContext.description) lines.push(`  Description: ${taskContext.description}`);
        if (taskContext.narration) lines.push(`  Original instructions: ${taskContext.narration.slice(0, 4_000)}`);
        if (taskContext.taskStatus) lines.push(`  Task status: ${taskContext.taskStatus}`);
        if (taskContext.authorityMode) lines.push(`  Authority mode: ${taskContext.authorityMode}`);
        if (taskContext.taskId && authorityMode === 'SUPERVISED') {
            lines.push('  In this mode a call that changes the task waits for the person to approve it here. If they decline, the result says so: do not retry that call unless they ask.');
        }
        if (operatorRole) lines.push(`  Operator role: ${operatorRole}`);
    }

    if (taskContext?.steps && taskContext.steps.length > 0) {
        const hasAnyRun = taskContext.steps.some((s) => s.hasExecution);
        lines.push(`  Workflow steps (${hasAnyRun ? 'sequence + run overlay' : 'saved sequence — no run yet'}):`);
        taskContext.steps.forEach((step, index) => {
            const icon = !step.hasExecution ? '○' : step.runStatus === 'COMPLETED' ? '✓' : step.runStatus === 'ACTIVE' ? '▶' : '·';
            lines.push(`  ${icon} ${index + 1}. ${step.title} | ${step.actorType}/${step.actorRole} | ${step.stepMode} | status:${step.runStatus}`);
            if (step.title === taskContext.nextRunnableStep) {
                lines.push(`    Acceptance: ${step.acceptanceCriteria.map((criterion) => `${criterion.id}=${criterion.description}`).join('; ')}`);
            }
        });
    }

    if (taskContext?.nextRunnableStep) {
        lines.push(`  Next step to execute: "${taskContext.nextRunnableStep}"`);
    }

    if (taskContext?.sequenceChangedAfterRunStarted) {
        lines.push('', '⚠ Sequence changed after run started:');
        if (taskContext.addedSteps?.length) lines.push(`  Added: ${taskContext.addedSteps.join(', ')}`);
        if (taskContext.changedSteps?.length) lines.push(`  Changed: ${taskContext.changedSteps.join(', ')}`);
        if (taskContext.missingRunExecutions?.length) lines.push(`  No execution yet: ${taskContext.missingRunExecutions.join(', ')}`);
        lines.push('  Summarise these changes to the user and confirm before continuing if they affect completed work.');
    }

    if (taskContext?.taskStatus) {
        const toolBlock = buildBlockedToolsBlock(taskContext.taskStatus);
        if (toolBlock) lines.push('', toolBlock);
    }

    if (taskContext?.taskStatus && TERMINAL_TASK_STATUSES.has(taskContext.taskStatus)) {
        if (authorityMode === 'SUPERVISED') {
            lines.push(
                '',
                `Task is ${taskContext.taskStatus}. You have full access — inspect, discuss, answer questions, or help the doer act on the outcome.`,
                'If the doer wants to reclaim, redo, or reopen this task, call claim_task with mode RESTART; it creates a new audited run from Step 1.',
                'Use claim_task with mode RESUME only when the doer explicitly asks to continue the previous run from its incomplete step.',
                'Only the assigned doer (task owner) can reopen a completed or cancelled task.',
            );
        } else {
            lines.push(
                '',
                `Task is ${taskContext.taskStatus}. You can read files, query task history, and help with follow-up analysis. Lifecycle mutations are not available in this mode.`,
            );
        }
    }

    return lines.join('\n');
}
