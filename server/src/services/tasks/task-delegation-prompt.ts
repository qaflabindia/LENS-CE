import type { AgentContext } from './task-types.js';
import { normalizeOptionalText } from './task-common-helpers.js';

export function getAgentRole(role: AgentContext['role']): 'REVIEWER' | 'DOER' {
    return role === 'REVIEWER' ? 'REVIEWER' : 'DOER';
}

export function buildDelegationPrompt(params: {
    task: any;
    targetAgentRole: 'DOER' | 'REVIEWER';
    runId?: string | null;
    stepExecutionId?: string | null;
    sequenceStep?: any;
    stepNarration?: string | null;
    allStepsWithStatus?: Array<{
        id: string;
        stepExecutionId?: string | null;
        title: string;
        stepMode: string;
        actorRole: string;
        orderIndex: number;
        description?: string | null;
        execStatus?: string | null;
        outputSummary?: string | null;
    }> | null;
    recentFeedback?: Array<{ message: string; role?: string | null }> | null;
}) {
    const runId = params.runId || 'Unassigned';
    const stepExecutionId = params.stepExecutionId || 'Unassigned';
    const stepTitle = params.sequenceStep?.title || 'Unspecified step';
    const stepMode = params.sequenceStep?.stepMode || 'EXECUTE';
    const sequenceStepId = params.sequenceStep?.id || 'Unassigned';
    const taskDescription = normalizeOptionalText(params.task?.description) || 'No task description provided.';
    const taskNarration = normalizeOptionalText(params.task?.narration) || 'No task narration provided.';
    const stepNarration = normalizeOptionalText(params.stepNarration)
        || normalizeOptionalText(params.sequenceStep?.description)
        || taskNarration;
    const laneInstruction = params.targetAgentRole === 'DOER'
        ? 'Execute this delegated step, produce evidence, then submit completion back to LENS.'
        : 'Review the delegated output, then approve or reject back to LENS with rationale.';

    const lines: string[] = [
        'LENS Delegated Step Brief',
        `Task ID: ${params.task.id}`,
        `Task Title: ${params.task.title}`,
        `Task Type: ${params.task.type || 'UNSPECIFIED'}`,
        `Task Priority: ${params.task.priority || 'MEDIUM'}`,
        `Run ID: ${runId}`,
        `Step Execution ID: ${stepExecutionId}`,
        `Sequence Step ID: ${sequenceStepId}`,
        `Sequence Step Title: ${stepTitle}`,
        `Sequence Step Mode: ${stepMode}`,
        `Target Agent Lane: ${params.targetAgentRole}`,
        '',
        'Task Description:',
        taskDescription,
        '',
        'Delegated Step Narration:',
        stepNarration,
    ];

    if (params.allStepsWithStatus && params.allStepsWithStatus.length > 0) {
        lines.push('', '## Task Runtime IDs');
        lines.push(`Task Run ID: ${runId}`);
        lines.push('Workflow Steps:');
        for (const step of params.allStepsWithStatus) {
            lines.push(
                `  - stepExecutionId: ${step.stepExecutionId || 'Unassigned'}, ` +
                `title: "${step.title}", status: ${step.execStatus || 'PENDING'}, role: ${step.actorRole}`,
            );
        }
    }

    if (params.allStepsWithStatus && params.allStepsWithStatus.length > 0) {
        const currentStepId = params.sequenceStep?.id;
        lines.push('', '## Workflow Sequence');
        lines.push('You are operating within a multi-step workflow. Here is the full execution plan:');
        lines.push('');
        for (const step of params.allStepsWithStatus) {
            const isCurrent = step.id === currentStepId;
            const statusIcon = isCurrent
                ? '▶ YOU ARE HERE'
                : step.execStatus === 'COMPLETED' ? '✅ COMPLETED'
                : step.execStatus === 'ACTIVE' ? '🔄 ACTIVE'
                : step.execStatus === 'FAILED' ? '❌ FAILED'
                : '⬜ PENDING';
            lines.push(`  ${step.orderIndex + 1}. [${step.actorRole} / ${step.stepMode}] ${step.title} — ${statusIcon}`);
            if (step.stepExecutionId) {
                lines.push(`     stepExecutionId: ${step.stepExecutionId}`);
            }
            if (step.description && !isCurrent) {
                lines.push(`     ${step.description}`);
            }
        }
    }

    const completedWithOutput = (params.allStepsWithStatus || []).filter(
        (s) => s.execStatus === 'COMPLETED' && s.outputSummary && s.id !== params.sequenceStep?.id,
    );
    if (completedWithOutput.length > 0) {
        lines.push('', '## Prior Step Outputs');
        lines.push('The following steps have already completed. Use their outputs as inputs for your work:');
        for (const step of completedWithOutput) {
            lines.push('', `### ${step.title}`);
            lines.push(step.outputSummary!);
        }
    }

    if (params.recentFeedback && params.recentFeedback.length > 0) {
        lines.push('', '## Task Feedback & Instructions');
        lines.push('The following feedback has been provided by the client or reviewer. Follow these instructions:');
        for (const fb of params.recentFeedback) {
            const from = fb.role ? `[${fb.role}]` : '[Participant]';
            lines.push(`${from} ${fb.message}`);
        }
    }

    lines.push('', '## Required Agent Flow');
    lines.push('1. Resolve the assigned role and claim the task when the role permits it.');
    lines.push('2. For file-based work, call `list_shared_files` once. Preserve returned paths unchanged and work in that same workspace. Never move, rename, copy, or overwrite source inputs.');
    lines.push('3. Reason over the compact tool and skill indexes. Call `discover_capabilities` for the relevant toolset with `checkAvailability: true`; call `skill_view` when a matching skill exists.');
    lines.push('4. Call the selected tool with the exact discovered input paths. For Python work, call `python_environment` with action "inspect" and install missing packages there before writing and running a focused script.');
    lines.push('5. Inspect each real tool result against the governing request, persist evidence, and continue from the first incomplete step only when no user-required step boundary is active.');
    lines.push('If `code_run_script` or `python_environment` is unavailable, call `request_capability_setup` to surface setup instructions, then stop and report the blocker.');
    lines.push('Do not run pip inside arbitrary scripts; use `python_environment` so dependencies are installed into the tenant-scoped Python environment and visible to subsequent script runs.');
    lines.push('');
    lines.push('Execution Requirement:');
    lines.push(laneInstruction);
    lines.push('When done, use the available LENS tool capabilities to record evidence and submit or complete the step.');

    return lines.join('\n');
}
