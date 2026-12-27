import { readFile } from 'fs/promises';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import path from 'path';
import { AppError } from '../lib/app-error.js';

export type ManagedAgentRole = 'RECEIVER' | 'DOER' | 'REVIEWER';

interface PromptTaskContext {
    id: string;
    title: string;
    description?: string | null;
    narration?: string | null;
    type?: string | null;
    priority?: string | null;
}

interface PromptDelegationContext {
    prompt?: string | null;
    runId?: string | null;
    stepExecutionId?: string | null;
    sequenceStepId?: string | null;
    sequenceStepTitle?: string | null;
    sequenceStepMode?: string | null;
    targetAgentRole?: ManagedAgentRole | null;
}

interface PromptRenderContext {
    task: PromptTaskContext;
    orgId: string;
    sessionKey: string;
    agentDid?: string | null;
    makerCheckerPolicy: string;
    sandboxProfile: string;
    toolIndex: string;
    skillIndex: string;
    delegation?: PromptDelegationContext | null;
}

// Role → skill name (identity skill in src/skills/<name>/SKILL.md)
const SKILL_BY_ROLE: Record<ManagedAgentRole, string> = {
    RECEIVER: 'receiver',
    DOER:     'doer',
    REVIEWER: 'reviewer',
};

// Fallback: legacy flat prompts (kept for backwards compatibility during migration)
const LEGACY_PROMPT_FILE_BY_ROLE: Record<ManagedAgentRole, string> = {
    RECEIVER: 'receiver.prompt.md',
    DOER:     'doer.prompt.md',
    REVIEWER: 'reviewer.prompt.md',
};

export class AgentPromptService {
    private readonly skillsDirectory = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../skills',
    );
    private readonly promptDirectory = path.resolve(
        path.dirname(fileURLToPath(import.meta.url)),
        '../prompts',
    );

    async render(role: ManagedAgentRole, context: PromptRenderContext) {
        const template = this.compactCapabilitySection(await this.loadTemplate(role));
        const delegationPrompt = context.delegation?.prompt?.trim()
            || 'No step-specific narration provided. Execute from the task context and report evidence.';
        const delegationStepContext = [
            `Run ID: ${context.delegation?.runId || 'Not provided'}`,
            `Step Execution ID: ${context.delegation?.stepExecutionId || 'Not provided'}`,
            `Sequence Step ID: ${context.delegation?.sequenceStepId || 'Not provided'}`,
            `Sequence Step Title: ${context.delegation?.sequenceStepTitle || 'Not provided'}`,
            `Sequence Step Mode: ${context.delegation?.sequenceStepMode || 'Not provided'}`,
            `Target Agent Lane: ${context.delegation?.targetAgentRole || role}`,
        ].join('\n');

        return template
            .replaceAll('{{TASK_ID}}',               context.task.id)
            .replaceAll('{{TASK_TITLE}}',             context.task.title)
            .replaceAll('{{TASK_DESCRIPTION}}',       context.task.description?.trim() || 'No description provided.')
            .replaceAll('{{TASK_NARRATION}}',         context.task.narration?.trim() || 'No narration provided.')
            .replaceAll('{{TASK_TYPE}}',              context.task.type?.trim() || 'UNSPECIFIED')
            .replaceAll('{{TASK_PRIORITY}}',          context.task.priority?.trim() || 'MEDIUM')
            .replaceAll('{{ORG_ID}}',                 context.orgId)
            .replaceAll('{{SESSION_KEY}}',            context.sessionKey)
            .replaceAll('{{AGENT_DID}}',              context.agentDid || 'No DID assigned')
            .replaceAll('{{DELEGATION_PROMPT}}',      delegationPrompt)
            .replaceAll('{{DELEGATION_STEP_CONTEXT}}', delegationStepContext)
            .replaceAll('{{MAKER_CHECKER_POLICY}}',   context.makerCheckerPolicy)
            .replaceAll('{{SANDBOX_PROFILE}}',        context.sandboxProfile)
            .replaceAll('{{TOOL_INDEX}}',             context.toolIndex)
            .replaceAll('{{SKILL_INDEX}}',            context.skillIndex);
    }

    private compactCapabilitySection(template: string): string {
        const flow = [
            '## Required Agent Flow',
            '',
            '1. Resolve the assigned role, authority, and governance boundaries.',
            '2. For file-based work, call `list_shared_files` once and preserve every returned workspace-relative path unchanged.',
            '3. Reason over the compact indexes below, then call `discover_capabilities` for the relevant toolset with `checkAvailability: true`; call `skill_view` for a matching skill.',
            '4. Call the selected available tool with the exact discovered input paths. Inspect the Python environment before Python execution.',
            '5. Verify each real tool result against the governing user request, persist evidence and outputs, then continue only when no user-required step boundary is active.',
            '',
            'Never move, rename, copy, or overwrite source inputs. Never rediscover a path already present in the file manifest.',
            '',
            '{{TOOL_INDEX}}',
            '',
            '{{SKILL_INDEX}}',
            '',
        ].join('\n');
        return template.replace(
            /## Available Capabilities[\s\S]*?(?=## (?:Execution Principles|Decomposition Guidance|Session))/,
            flow,
        );
    }

    private async loadTemplate(role: ManagedAgentRole): Promise<string> {
        // Primary: load from skills directory (SKILL.md, strip frontmatter)
        const skillName = SKILL_BY_ROLE[role];
        const skillPath = path.join(this.skillsDirectory, skillName, 'SKILL.md');

        if (existsSync(skillPath)) {
            const raw = await readFile(skillPath, 'utf8');
            return this.stripFrontmatter(raw);
        }

        // Fallback: legacy flat prompt file
        const legacyPath = path.join(this.promptDirectory, LEGACY_PROMPT_FILE_BY_ROLE[role]);
        if (existsSync(legacyPath)) {
            return await readFile(legacyPath, 'utf8');
        }

        throw new AppError(`Prompt template missing for role ${role}. Expected skill at ${skillPath}`, 500);
    }

    private stripFrontmatter(raw: string): string {
        if (!raw.startsWith('---')) return raw;
        const end = raw.indexOf('\n---\n', 3);
        if (end === -1) return raw;
        return raw.slice(end + 5).trim();
    }
}
