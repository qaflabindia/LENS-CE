import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { createHash, randomUUID } from 'node:crypto';
import prisma from '../../lib/prisma.js';
import { SkillService } from '../../services/skill.service.js';
import { TaskService } from '../../services/task.service.js';
import { ExecutionPolicyService } from '../../services/execution-policy.service.js';
import { CAPABILITY_NAMES } from '../../agents/constants.js';
import { LensCapabilityExecutorService } from '../../agents/collaboration/lens-capability-executor.service.js';
import { taskCapabilityRegistry } from '../../agents/capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../../agents/capabilities/handler-discovery.js';
import { buildCapabilityIndexPrompt } from '../../agents/capabilities/capability-index.js';
import { createAgentProvider } from '../../agents/providers/provider.factory.js';
import type {
    AgentRole,
    ConversationMessage,
    AgentRunInput,
    ToolApprovalAnswer,
} from '../../agents/types.js';
import { AgentGovernanceService } from '../../agents/governance/agent-governance.service.js';
import { InteractiveChatGovernance } from '../../agents/governance/interactive-chat-governance.js';
import { ToolCallLoopRunner } from '../../agents/cognition/tool-call-loop.js';
import { ProgressStateMachine } from '../../agents/cognition/progress-state-machine.js';
import { getOrBuildCompressor } from '../../agents/context/compression.service.js';
import { composeAgentResponseModePrompt, type AgentResponseMode } from '../../agents/response-mode.js';
import { sanitizeConversationHistory } from '../../agents/context/conversation-history.js';
import { finalizeAgentSessionByKey } from '../../agents/control/agent-session-lifecycle.js';
import { getCapabilitiesForOperator, resolveChatMaxTurns } from '../../agents/governance/chat-operator-policy.js';
import { guardrailConfigForAuthorityMode } from '../../agents/governance/tool-loop-guardrail.js';
import { createOrgToolPolicyHook } from '../../agents/governance/tool-policy-hooks.js';
import type { AuthorityMode } from '../../agents/governance/authority-mode.js';
import type { ActiveChatRun } from '../../services/agent-chat-admission.service.js';
import {
    agentDisplayMessagesFromHistory,
    shouldRestoreAgentConversation,
} from '../../services/agent-conversation.service.js';
import {
    resolveCredentials,
    stripMentionsText,
    restoreHistoryFromStorage,
    GLOBAL_SESSION_KEY,
    defaultWorkflowObjective,
    type TaskContext,
    type ChatMessage,
} from './workflow-chat-provider.service.js';
import { buildInteractiveAgentSystemPrompt } from './workflow-chat-prompts.js';
import { retrieveUserIntent, retrieveRelevantSkills } from './intent-classifier.service.js';
import { openEventStream, SseAgentEventPublisher } from './chat-sse-publisher.service.js';
import { notifyChatMentions } from './chat-mentions.service.js';

const SAFETY_MAX_TURNS = 10;

export const capabilityExecutor = new LensCapabilityExecutorService();
export const governanceService = new AgentGovernanceService();

export interface AgentChatBody {
    messages: ChatMessage[];
    taskContext?: TaskContext;
    model?: string;
    maxToolTurns?: number;
    cavemanMode?: boolean;
    meceMode?: boolean;
    approval?: unknown;
    takeOver?: unknown;
}

export interface AdmittedAgentChat {
    body: AgentChatBody;
    responseMode: AgentResponseMode;
    taskContext: TaskContext | undefined;
    validMessages: ChatMessage[];
    chatSessionKey: string;
    authorityMode: AuthorityMode;
    approval: ToolApprovalAnswer | null;
    chatRun: ActiveChatRun;
}

export async function runAgentChat(req: Request, res: Response, admitted: AdmittedAgentChat): Promise<void> {
    const user = req.user!;
    const orgId = user.orgId;
    const { body, taskContext, validMessages, chatSessionKey, authorityMode, approval, chatRun } = admitted;
    const { model: modelOverride, maxToolTurns: requestedMaxTurns } = body;

    const [creds, orgData, cavemanSkill, meceSkill] = await Promise.all([
        resolveCredentials(orgId, modelOverride),
        prisma.organization.findUnique({ where: { id: orgId }, select: { settings: true } }),
        admitted.responseMode === 'caveman' ? SkillService.viewSkill('caveman') : Promise.resolve(null),
        admitted.responseMode === 'mece' ? SkillService.viewSkill('mece') : Promise.resolve(null),
    ]);
    if (!creds) {
        res.status(503).json({ error: 'Intelligence engine not configured — enable a provider and store its API key in Admin → Hub.' });
        return;
    }
    if (admitted.responseMode === 'mece' && !meceSkill) {
        res.status(503).json({ error: 'MECE mode is unavailable because its system skill could not be loaded.' });
        return;
    }
    const { apiKey, model, providerKey, settings } = creds;
    const chatMaxTurns = resolveChatMaxTurns(requestedMaxTurns, orgData?.settings, SAFETY_MAX_TURNS);

    await discoverCapabilityHandlers();
    const provider = createAgentProvider(providerKey, apiKey, settings);
    const agentRole: AgentRole = user.role === 'REVIEWER' ? 'REVIEWER' : 'DOER';

    const roleScopedCapabilities = getCapabilitiesForOperator(taskCapabilityRegistry, user.role, agentRole, Boolean(taskContext?.taskId), authorityMode);

    const runAbort = chatRun.abort;
    res.once('close', () => {
        if (!res.writableEnded) runAbort.abort('CLIENT_DISCONNECTED');
    });

    let workspaceRootId = 'workspace';
    if (taskContext?.taskId) {
        const agentSession = await TaskService.ensureAgentSession({
            userId: user.id,
            orgId,
            taskId: taskContext.taskId,
            role: agentRole,
            email: user.email ?? '',
            sessionKey: chatSessionKey,
        }, taskContext.taskId, {
            taskRunId: taskContext.runId ?? null,
            revive: true,
        });
        workspaceRootId = agentSession.workspaceRootId;
    }

    const runtimePolicy = await ExecutionPolicyService.resolveForSession(
        orgId,
        agentRole,
        chatSessionKey,
        taskContext?.taskType ?? null,
        taskContext?.priority ?? null,
    );

    const boundTaskId = taskContext?.taskId;
    const governance = (user.role === 'SOVEREIGN_ADMIN' || user.role === 'ADMIN')
        ? new InteractiveChatGovernance(taskCapabilityRegistry, authorityMode, { adminOperator: true, taskId: boundTaskId })
        : authorityMode === 'AUTONOMOUS'
            ? governanceService
            : new InteractiveChatGovernance(taskCapabilityRegistry, authorityMode, { taskId: boundTaskId });

    let initialHistory: ConversationMessage[];
    let storedAgentContext: unknown = null;
    if (taskContext?.taskId) {
        if (shouldRestoreAgentConversation(taskContext.taskStatus, user.role, Boolean(approval))) {
            const storedConv = await prisma.workflowConversation.findUnique({
                where: { userId_taskId: { userId: user.id, taskId: taskContext.taskId } },
                select: { chatHistory: true, agentContext: true },
            });
            storedAgentContext = storedConv?.agentContext ?? null;
            initialHistory = restoreHistoryFromStorage(storedConv?.chatHistory as ConversationMessage[] | null, validMessages, Boolean(approval));
        } else {
            const textOnly = restoreHistoryFromStorage(null, validMessages);
            const latestUserMessage = textOnly.slice().reverse().find((message) => message.role === 'user');
            initialHistory = latestUserMessage ? [latestUserMessage] : [];
        }
    } else {
        const storedConv = await (prisma.workflowConversation as any).findUnique({
            where: { userId_sessionKey: { userId: user.id, sessionKey: GLOBAL_SESSION_KEY } },
            select: { chatHistory: true, agentContext: true },
        });
        storedAgentContext = storedConv?.agentContext ?? null;
        initialHistory = restoreHistoryFromStorage(storedConv?.chatHistory as ConversationMessage[] | null, validMessages, Boolean(approval));
    }

    const seedPrompt = stripMentionsText([...validMessages].reverse().find((m) => m.role === 'user')?.content ?? '');
    const lastAssistantMessage = ([...validMessages].reverse().find((m) => m.role === 'assistant')?.content ?? '').slice(0, 2_000);
    const progressState = new ProgressStateMachine().normalizeProgressState(storedAgentContext);
    if (approval && progressState.pendingApproval?.toolCallId !== approval.toolCallId) {
        res.status(410).json({ error: 'This approval is no longer waiting. Send a message to continue.' });
        return;
    }

    const retrievedIntent = approval ? null : await retrieveUserIntent(provider, {
        runId: randomUUID(),
        orgId,
        taskId: taskContext?.taskId ?? chatSessionKey,
        agentRole,
        sessionKey: chatSessionKey,
        prompt: seedPrompt,
        capabilities: [],
        providerConfig: { providerKey, model, settings },
    }, seedPrompt, taskContext ?? null, progressState, lastAssistantMessage);

    if (retrievedIntent) {
        console.log(
            `[AgentChat] session=${chatSessionKey.slice(-12)} ` +
            `intent=${retrievedIntent.requestKind}/${retrievedIntent.scope} ` +
            `targetsActiveStep=${retrievedIntent.targetsActiveStep} ` +
            `cadence=${retrievedIntent.cadence} ` +
            `needsTools=${retrievedIntent.needsToolOrSkill} `,
        );
    }
    progressState.blockers = progressState.blockers.filter(
        (blocker) => !blocker.startsWith('INTENT_VERIFICATION_FAILED:'),
    );
    if (progressState.phase === 'BLOCKED' && progressState.blockers.length === 0) {
        progressState.phase = 'EXECUTION';
    }
    const isContinuation = retrievedIntent?.isContinuation ?? true;
    if (retrievedIntent?.cadence === 'PAUSE_AFTER_EACH_STEP') {
        progressState.pauseAfterEachStep = true;
    } else if (retrievedIntent?.cadence === 'CONTINUOUS') {
        progressState.pauseAfterEachStep = false;
    }
    if (retrievedIntent) {
        progressState.lastIntentClassification = {
            request: seedPrompt,
            ...retrievedIntent,
            classifiedAt: new Date().toISOString(),
        };
    }
    const reclaimRestartRequested = retrievedIntent?.requestKind === 'EXECUTE'
        && retrievedIntent.scope === 'workflow'
        && retrievedIntent.restartRequested;
    if (reclaimRestartRequested) {
        progressState.phase = 'EXECUTION';
        progressState.claimedTask = false;
        progressState.completedCapabilities = [];
        progressState.completedSteps = [];
        progressState.blockers = [];
        progressState.recentFailures = [];
        progressState.activeErrors = [];
        progressState.recentOutputPaths = [];
        progressState.lastWrittenScriptPath = null;
        progressState.fulfillmentCapsules = [];
    }
    const hasRunnableDoerWork = Boolean(taskContext?.steps?.some((step) => (
        step.actorRole === 'DOER'
        && ['ACTIVE', 'READY', 'NO_EXECUTION', 'PENDING'].includes(step.runStatus)
    )));
    const executionRequested = retrievedIntent?.requestKind === 'EXECUTE';
    const workflowScoped = Boolean(taskContext?.taskId && executionRequested && retrievedIntent?.scope === 'workflow');
    const boundedStepExecution = Boolean(
        taskContext?.taskId
        && executionRequested
        && retrievedIntent?.scope === 'bounded'
        && retrievedIntent.targetsActiveStep
        && hasRunnableDoerWork,
    );
    if (taskContext?.taskId) {
        if (workflowScoped) {
            progressState.workflowObjective = isContinuation && progressState.workflowObjective
                ? progressState.workflowObjective
                : retrievedIntent?.rootRequest || defaultWorkflowObjective(taskContext);
            if (hasRunnableDoerWork && progressState.phase === 'DONE') {
                progressState.phase = 'EXECUTION';
                progressState.completedCapabilities = progressState.completedCapabilities
                    .filter((name) => name !== CAPABILITY_NAMES.SUBMIT_TASK);
            }
        }
        progressState.activeWorkflowStep = taskContext.nextRunnableStep ?? null;
        progressState.remainingWorkflowSteps = (taskContext.steps ?? [])
            .filter((step) => (
                step.actorRole === 'DOER'
                && !['COMPLETED', 'SKIPPED'].includes(step.runStatus)
            ))
            .map((step) => step.title);
        progressState.workflowStepStatuses = (taskContext.steps ?? []).map((step) => ({
            title: step.title,
            status: step.runStatus,
            actorRole: step.actorRole,
        }));
        progressState.updatedAt = new Date().toISOString();
    }
    const shouldExposeToolsAndSkills = Boolean(
        approval
        || retrievedIntent?.needsToolOrSkill
        || workflowScoped
        || boundedStepExecution
        || progressState.phase === 'RECOVERY'
        || (progressState.activeErrors?.length ?? 0) > 0
    );

    const capabilities = roleScopedCapabilities;
    const skillQuery = [
        seedPrompt,
        taskContext?.title,
        taskContext?.description,
        taskContext?.narration,
        taskContext?.nextRunnableStep,
    ].filter(Boolean).join(' ');

    const skillCacheValid = !taskContext?.sequenceChangedAfterRunStarted;
    if (!skillCacheValid) {
        progressState.selectedSkillNames = null;
    }
    const { block: skillsBlock, selectedSkillNames: resolvedSkillNames } = shouldExposeToolsAndSkills
        ? await retrieveRelevantSkills(provider, {
            runId: randomUUID(),
            orgId,
            taskId: taskContext?.taskId ?? chatSessionKey,
            agentRole,
            sessionKey: chatSessionKey,
            prompt: seedPrompt,
            capabilities: [],
            providerConfig: { providerKey, model, settings },
        }, orgId, skillQuery, taskContext ?? null, progressState.selectedSkillNames)
        : { block: '', selectedSkillNames: progressState.selectedSkillNames };

    if (resolvedSkillNames) {
        progressState.selectedSkillNames = resolvedSkillNames;
    }
    const toolsBlock = shouldExposeToolsAndSkills ? buildCapabilityIndexPrompt(capabilities) : '';
    console.log(
        `[AgentChat] session=${chatSessionKey.slice(-12)} ` +
        `index_exposed=${shouldExposeToolsAndSkills} ` +
        `tool_count=${capabilities.length} ` +
        `skills_hash=${createHash('sha256').update(skillsBlock).digest('hex').slice(0, 16)} ` +
        `skills_chars=${skillsBlock.length}`,
    );
    const baseAgentSystemPrompt = buildInteractiveAgentSystemPrompt(
        taskContext,
        skillsBlock,
        toolsBlock,
        user.role,
        authorityMode,
        ExecutionPolicyService.buildPromptBlock(runtimePolicy),
    );
    const responseModeSkill = admitted.responseMode === 'mece' ? meceSkill : cavemanSkill;
    const agentSystemPrompt = composeAgentResponseModePrompt(baseAgentSystemPrompt, responseModeSkill?.body);
    const runInput: AgentRunInput = {
        runId: randomUUID(),
        orgId,
        taskId: taskContext?.taskId ?? chatSessionKey,
        agentRole,
        sessionKey: chatSessionKey,
        prompt: seedPrompt,
        systemPrompt: agentSystemPrompt,
        capabilities,
        providerConfig: { providerKey, model, settings },
        messages: initialHistory,
        maxToolTurns: chatMaxTurns,
        metadata: { progressState },
        approval: approval ?? undefined,
        signal: runAbort.signal,
    };

    if (!approval) notifyChatMentions(user, taskContext?.taskId ?? null, seedPrompt);

    openEventStream(res);

    const contextCompressor = await getOrBuildCompressor(orgId, { providerKey, apiKey, model });
    const publisher = new SseAgentEventPublisher(res);
    const runner = new ToolCallLoopRunner({
        provider,
        executor: capabilityExecutor,
        publisher,
        governance,
        maxToolTurns: chatMaxTurns,
        runtimeMode: 'chat',
        contextCompressor,
        steering: chatRun.steering,
        guardrail: guardrailConfigForAuthorityMode(authorityMode),
        policyHooks: [createOrgToolPolicyHook()],
    });

    let runnerOutcome: Awaited<ReturnType<ToolCallLoopRunner['run']>> | null = null;
    let runnerError: unknown = null;
    try {
        runnerOutcome = await runner.run(runInput, {
            agentUserId: user.id,
            agentEmail: user.email ?? '',
            agentDid: `did:lens:chat:${user.id}`,
            orgId,
            taskId: taskContext?.taskId ?? chatSessionKey,
            agentRole,
            sessionKey: chatSessionKey,
            anchoringFailureMode: 'queue_for_retry',
            workspaceRootId,
            callerRole: user.role,
        });
    } catch (error) {
        runnerError = error;
        const message = error instanceof Error ? error.message : String(error);
        console.error('[AgentChat] Runner failed:', error);
        await publisher.publishStatus(
            {
                orgId,
                taskId: taskContext?.taskId ?? chatSessionKey,
                sessionKey: chatSessionKey,
                agentRole,
            },
            'FAILED',
            `Agent runtime failed before completion: ${message}`,
        ).catch((publishError) => {
            console.error('[AgentChat] Failed to publish runner failure:', publishError);
        });
        await publisher.publishDone(
            {
                orgId,
                taskId: taskContext?.taskId ?? chatSessionKey,
                sessionKey: chatSessionKey,
                agentRole,
            },
            `Agent runtime failed before completion: ${message}`,
        ).catch(() => {});
    } finally {
        const unread = await chatRun.close();
        if (unread.length > 0) publisher.publishSteerReturned(unread);

        const finalHistory = sanitizeConversationHistory(runner.getFinalHistory());
        const finalProgressState = runner.getFinalProgressState() ?? progressState;
        const agentMessages = agentDisplayMessagesFromHistory(finalHistory);
        if (finalHistory.length > 0) {
            if (taskContext?.taskId) {
                await prisma.workflowConversation.upsert({
                    where: { userId_taskId: { userId: user.id, taskId: taskContext.taskId } },
                    create: {
                        id: randomUUID(),
                        userId: user.id,
                        orgId,
                        taskId: taskContext.taskId,
                        messages: [],
                        agentMessages,
                        chatHistory: finalHistory as any,
                        agentContext: finalProgressState as unknown as Prisma.InputJsonValue,
                        updatedAt: new Date(),
                    },
                    update: {
                        agentMessages,
                        chatHistory: finalHistory as any,
                        agentContext: finalProgressState as unknown as Prisma.InputJsonValue,
                        updatedAt: new Date(),
                    },
                });
            } else {
                await (prisma.workflowConversation as any).upsert({
                    where: { userId_sessionKey: { userId: user.id, sessionKey: GLOBAL_SESSION_KEY } },
                    create: {
                        id: randomUUID(),
                        userId: user.id,
                        orgId,
                        sessionKey: GLOBAL_SESSION_KEY,
                        messages: [],
                        agentMessages,
                        chatHistory: finalHistory as any,
                        agentContext: finalProgressState as unknown as Prisma.InputJsonValue,
                        updatedAt: new Date(),
                    },
                    update: {
                        agentMessages,
                        chatHistory: finalHistory as any,
                        agentContext: finalProgressState as unknown as Prisma.InputJsonValue,
                        updatedAt: new Date(),
                    },
                });
            }
        }
        res.end();
        if (taskContext?.taskId) {
            const finalOutcome = runnerOutcome ?? runner.getFinalOutcome();
            const terminalStatus = runnerError
                ? 'FAILED'
                : finalOutcome?.status === 'COMPLETED' || finalOutcome?.status === 'FAILED' || finalOutcome?.status === 'CANCELLED'
                    ? finalOutcome.status
                    : null;
            if (terminalStatus) {
                await finalizeAgentSessionByKey(
                    chatSessionKey,
                    terminalStatus,
                    runnerError instanceof Error
                        ? runnerError.message
                        : finalOutcome?.errorMessage ?? null,
                    ['RUNNING'],
                ).catch((error) => {
                    console.error('[AgentChat] Failed to finalize execution session:', error);
                });
            }
        }
    }
}
