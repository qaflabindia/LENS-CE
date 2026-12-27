import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'node:crypto';
import prisma from '../lib/prisma.js';
import { SkillService } from '../services/skill.service.js';
import { CAPABILITY_NAMES } from '../agents/constants.js';
import { taskCapabilityRegistry } from '../agents/capabilities/capability.registry.js';
import { discoverCapabilityHandlers } from '../agents/capabilities/handler-discovery.js';
import { createAgentProvider } from '../agents/providers/provider.factory.js';
import type { ConversationMessage, AgentRunInput } from '../agents/types.js';
import { InteractiveChatGovernance } from '../agents/governance/interactive-chat-governance.js';
import { resolveAuthorityMode } from '../agents/governance/authority-mode.js';
import { resolveChatMaxTurns } from '../agents/governance/chat-operator-policy.js';
import { ToolCallLoopRunner } from '../agents/cognition/tool-call-loop.js';
import { ProgressStateMachine } from '../agents/cognition/progress-state-machine.js';
import { getOrBuildCompressor } from '../agents/context/compression.service.js';
import { resolveAgentResponseMode } from '../agents/response-mode.js';
import { agentChatAdmission } from '../services/agent-chat-admission.service.js';
import { RagasResponseScoringService } from '../agents/evaluation/ragas-response-scoring.service.js';
import {
    agentDisplayMessagesFromHistory,
    shouldRestoreAgentConversation,
} from '../services/agent-conversation.service.js';
import {
    GLOBAL_SESSION_KEY,
    resolveUsableProviderConfigs,
    resolveCredentials,
    providerModel,
    isChatMessage,
    extractAndResolveTaskContext,
    approvalCard,
    stripMentionsText,
    type TaskContext,
    type ChatMessage,
} from './workflow-design/workflow-chat-provider.service.js';
import { buildSystemPrompt } from './workflow-design/workflow-chat-prompts.js';
import { openEventStream, SseAgentEventPublisher } from './workflow-design/chat-sse-publisher.service.js';
import { isGEPAAvailable, runGEPA, runSkillOptReflection } from './workflow-design/gepa-evolution.service.js';
import { parseApprovalAnswer, notifyChatMentions } from './workflow-design/chat-mentions.service.js';
import {
    capabilityExecutor,
    runAgentChat,
    type AgentChatBody,
} from './workflow-design/agent-chat-runner.service.js';

const MAX_HISTORY_MESSAGES = 40;
const DESIGN_SAFETY_MAX_TURNS = 10;

export async function uploadToShared(req: Request, res: Response): Promise<void> {
    if (!req.file) {
        res.status(400).json({ error: 'No file uploaded.' });
        return;
    }
    const sizeKb = Math.round(req.file.size / 1024);
    res.status(200).json({
        status: 'success',
        data: {
            filename: req.file.filename,
            originalName: req.file.originalname,
            sizeKb,
        },
    });
}

export async function getConversation(req: Request, res: Response): Promise<void> {
    const userId = req.user!.id;
    const taskId = (req.query.taskId as string | undefined) || null;
    const mode = req.query.mode === 'agent' ? 'agent' : 'workflow';

    let record;
    if (taskId) {
        record = await prisma.workflowConversation.findUnique({
            where: { userId_taskId: { userId, taskId } },
            select: { messages: true, agentMessages: true, chatHistory: true, agentContext: true, updatedAt: true },
        });
    } else {
        record = await (prisma.workflowConversation as any).findUnique({
            where: { userId_sessionKey: { userId, sessionKey: GLOBAL_SESSION_KEY } },
            select: { messages: true, agentMessages: true, chatHistory: true, agentContext: true, updatedAt: true },
        });
    }

    if (!record) {
        res.json({ messages: [] });
        return;
    }

    if (mode === 'agent' && taskId) {
        const task = await prisma.task.findFirst({
            where: { id: taskId, orgId: req.user!.orgId },
            select: { status: true },
        });
        if (!task || !shouldRestoreAgentConversation(task.status, req.user!.role)) {
            res.json({ messages: [], updatedAt: record.updatedAt });
            return;
        }
    }

    if (mode !== 'agent') {
        res.json({ messages: record.messages, updatedAt: record.updatedAt });
        return;
    }
    const agentMessages = Array.isArray(record.agentMessages) && record.agentMessages.length > 0
        ? record.agentMessages
        : agentDisplayMessagesFromHistory(record.chatHistory);

    const waiting = new ProgressStateMachine().normalizeProgressState(record.agentContext).pendingApproval;
    res.json({
        messages: agentMessages,
        updatedAt: record.updatedAt,
        pendingApproval: waiting ? { ...approvalCard(waiting), requestedAt: waiting.requestedAt } : null,
    });
}

export async function saveConversation(req: Request, res: Response): Promise<void> {
    const userId = req.user!.id;
    const orgId = req.user!.orgId;
    const { taskId, messages, mode: requestedMode } = req.body as {
        taskId?: string | null;
        messages?: unknown[];
        mode?: unknown;
    };
    const mode = requestedMode === 'agent' ? 'agent' : 'workflow';

    if (!Array.isArray(messages)) {
        res.status(400).json({ error: 'messages array is required.' });
        return;
    }

    const sanitized = messages
        .filter(isChatMessage)
        .map((m) => ({ role: m.role, content: m.content }));

    if (taskId) {
        await prisma.workflowConversation.upsert({
            where: { userId_taskId: { userId, taskId } },
            create: {
                id: randomUUID(),
                userId,
                orgId,
                taskId,
                messages: mode === 'workflow' ? sanitized : [],
                agentMessages: mode === 'agent' ? sanitized : [],
                updatedAt: new Date(),
            },
            update: mode === 'agent'
                ? {
                    agentMessages: sanitized,
                    ...(sanitized.length === 0
                        ? { chatHistory: Prisma.DbNull, agentContext: Prisma.DbNull }
                        : {}),
                    updatedAt: new Date(),
                }
                : { messages: sanitized, updatedAt: new Date() },
        });
    } else {
        await (prisma.workflowConversation as any).upsert({
            where: { userId_sessionKey: { userId, sessionKey: GLOBAL_SESSION_KEY } },
            create: {
                id: randomUUID(),
                userId,
                orgId,
                taskId: null,
                sessionKey: GLOBAL_SESSION_KEY,
                messages: mode === 'workflow' ? sanitized : [],
                agentMessages: mode === 'agent' ? sanitized : [],
                updatedAt: new Date(),
            },
            update: mode === 'agent'
                ? {
                    agentMessages: sanitized,
                    ...(sanitized.length === 0 ? { chatHistory: Prisma.DbNull } : {}),
                    updatedAt: new Date(),
                }
                : { messages: sanitized, updatedAt: new Date() },
        });
    }

    res.json({ ok: true });
}

export async function listProviders(req: Request, res: Response): Promise<void> {
    const orgId = req.user!.orgId;
    const configs = await resolveUsableProviderConfigs(orgId);
    res.json({
        providers: configs.map(({ config }) => ({
            providerKey: config.providerKey,
            model: providerModel(config),
            enabled: config.enabled,
        })),
    });
}

export async function scoreAgentResponse(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const { question, answer, contexts: rawContexts, model: modelOverride, taskId } = req.body as {
        question?: unknown;
        answer?: unknown;
        contexts?: unknown;
        model?: unknown;
        taskId?: unknown;
    };
    if (typeof question !== 'string' || !question.trim() || typeof answer !== 'string' || !answer.trim()) {
        res.status(400).json({ error: 'question and answer are required.' });
        return;
    }
    const contexts = Array.isArray(rawContexts)
        ? rawContexts.filter((value): value is string => typeof value === 'string')
        : [];
    const resolvedTaskContext = typeof taskId === 'string' && taskId
        ? await extractAndResolveTaskContext(user.orgId, { taskId })
        : undefined;
    if (resolvedTaskContext) {
        contexts.unshift(`task_context: ${JSON.stringify(resolvedTaskContext)}`);
    }
    const creds = await resolveCredentials(
        user.orgId,
        typeof modelOverride === 'string' ? modelOverride : undefined,
    );
    if (!creds) {
        res.status(503).json({ error: 'Response scoring is not configured for this Hub.' });
        return;
    }
    const providerConfig = {
        providerKey: creds.providerKey,
        model: creds.model,
        settings: creds.settings,
    };
    const scorer = new RagasResponseScoringService(
        createAgentProvider(creds.providerKey, creds.apiKey, creds.settings),
        providerConfig,
    );
    const evaluation = await scorer.score({
        orgId: user.orgId,
        taskId: typeof taskId === 'string' && taskId ? taskId : randomUUID(),
        question,
        answer,
        contexts,
    });
    res.json({ status: 'success', data: evaluation });
}

export async function workflowDesignChat(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const orgId = user.orgId;

    const { messages, taskContext: initialTaskContext, model: modelOverride, maxToolTurns: requestedMaxTurns, cavemanMode } = req.body as {
        messages: ChatMessage[];
        taskContext?: TaskContext;
        model?: string;
        maxToolTurns?: number;
        cavemanMode?: boolean;
    };

    if (!Array.isArray(messages) || messages.length === 0) {
        res.status(400).json({ error: 'messages array is required and must not be empty.' });
        return;
    }

    const taskContext = await extractAndResolveTaskContext(orgId, initialTaskContext);

    const validMessages = messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-MAX_HISTORY_MESSAGES);

    if (validMessages.length === 0) {
        res.status(400).json({ error: 'No valid messages found.' });
        return;
    }

    const [creds, orgData, cavemanSkill] = await Promise.all([
        resolveCredentials(orgId, modelOverride),
        prisma.organization.findUnique({ where: { id: orgId }, select: { settings: true } }),
        cavemanMode ? SkillService.viewSkill('caveman') : Promise.resolve(null),
    ]);
    if (!creds) {
        res.status(503).json({ error: 'Workflow assistant is not configured — enable a provider and store its API key in Admin → Organizations.' });
        return;
    }
    const { apiKey, model, providerKey, settings } = creds;

    const chatMaxTurns = resolveChatMaxTurns(requestedMaxTurns, orgData?.settings, DESIGN_SAFETY_MAX_TURNS);

    await discoverCapabilityHandlers();

    const dataCaps = taskCapabilityRegistry.listByToolset('data');
    const workflowCaps = taskCapabilityRegistry.listByToolset('workflow');
    const skillCaps = taskCapabilityRegistry.listByToolset('skills').filter(
        (capability) => capability.name === CAPABILITY_NAMES.SKILLS_LIST
            || capability.name === CAPABILITY_NAMES.SKILL_VIEW,
    );

    const chatSessionKey = randomUUID();
    const provider = createAgentProvider(providerKey, apiKey, settings);
    const seedPrompt = [...validMessages].reverse().find((m) => m.role === 'user')?.content ?? '';
    const initialHistory: ConversationMessage[] = validMessages.map((m) => ({
        role: m.role,
        content: [{ type: 'text', text: m.content }],
    }));

    const baseSystemPrompt = buildSystemPrompt(taskContext);
    const systemPrompt = cavemanSkill?.body
        ? `${baseSystemPrompt}\n\n---\n${cavemanSkill.body}`
        : baseSystemPrompt;

    const runInput: AgentRunInput = {
        runId: randomUUID(),
        orgId,
        taskId: taskContext?.taskId ?? chatSessionKey,
        agentRole: 'DOER',
        sessionKey: chatSessionKey,
        prompt: seedPrompt,
        systemPrompt,
        capabilities: [...workflowCaps, ...dataCaps, ...skillCaps],
        providerConfig: { providerKey, model, settings },
        messages: initialHistory,
        maxToolTurns: chatMaxTurns,
    };

    openEventStream(res);

    const contextCompressor = await getOrBuildCompressor(orgId, { providerKey, apiKey, model });

    const runner = new ToolCallLoopRunner({
        provider,
        executor: capabilityExecutor,
        publisher: new SseAgentEventPublisher(res),
        governance: new InteractiveChatGovernance(taskCapabilityRegistry, 'DEFAULT', {
            adminOperator: user.role === 'SOVEREIGN_ADMIN' || user.role === 'ADMIN',
        }),
        maxToolTurns: chatMaxTurns,
        runtimeMode: 'chat',
        lazyToolLoading: false,
        contextCompressor,
    });

    try {
        await runner.run(runInput, {
            agentUserId: user.id,
            agentEmail: user.email ?? '',
            agentDid: `did:lens:chat:${user.id}`,
            orgId,
            taskId: taskContext?.taskId ?? chatSessionKey,
            agentRole: 'DOER',
            sessionKey: chatSessionKey,
            anchoringFailureMode: 'queue_for_retry',
        });
    } finally {
        res.end();
    }
}

export async function agentChat(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const orgId = user.orgId;
    const body = req.body as AgentChatBody;

    const responseMode = resolveAgentResponseMode(body.cavemanMode, body.meceMode);
    if (!responseMode.ok) {
        res.status(400).json({ error: responseMode.error });
        return;
    }

    if (!Array.isArray(body.messages) || body.messages.length === 0) {
        res.status(400).json({ error: 'messages array is required.' });
        return;
    }

    const taskContext = await extractAndResolveTaskContext(orgId, body.taskContext);

    const validMessages = body.messages
        .filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.content === 'string')
        .slice(-MAX_HISTORY_MESSAGES);

    if (validMessages.length === 0) {
        res.status(400).json({ error: 'No valid messages found.' });
        return;
    }

    const chatSessionKey = taskContext?.taskId
        ? `chat:${user.id}:${taskContext.taskId}:run:${taskContext.runId ?? 'unbound'}`
        : `chat:${user.id}:${GLOBAL_SESSION_KEY}`;
    const approval = parseApprovalAnswer(body.approval);
    const latestUserText = stripMentionsText(
        [...validMessages].reverse().find((m) => m.role === 'user')?.content ?? '',
    );
    const authorityMode = taskContext?.taskId
        ? resolveAuthorityMode((await prisma.task.findFirst({
            where: { id: taskContext.taskId, orgId },
            select: { agentAuthorityMode: true },
          }).catch(() => null))?.agentAuthorityMode ?? null)
        : resolveAuthorityMode(null);

    const entry = await agentChatAdmission.enter({
        orgId,
        userId: user.id,
        taskId: taskContext?.taskId ?? null,
        sessionKey: chatSessionKey,
        message: approval ? null : latestUserText,
        takeOver: body.takeOver === true,
        readOnly: Boolean(taskContext?.taskId) && authorityMode === 'DEFAULT',
    });
    if (entry.kind === 'steered') {
        notifyChatMentions(user, taskContext?.taskId ?? null, latestUserText);
        res.status(202).json({ queued: true });
        return;
    }
    if (entry.kind === 'busy') {
        res.status(409).json({ error: 'The chat is still working. Answer the approval once it stops.' });
        return;
    }
    if (entry.kind === 'takeover_required') {
        openEventStream(res);
        res.write(`data: ${JSON.stringify({ type: 'takeover_required', holders: entry.holders })}\n\n`);
        res.end();
        return;
    }

    try {
        await runAgentChat(req, res, {
            body,
            responseMode: responseMode.mode,
            taskContext,
            validMessages,
            chatSessionKey,
            authorityMode,
            approval,
            chatRun: entry.run,
        });
    } finally {
        entry.run.release();
    }
}

export async function evolveSkill(req: Request, res: Response): Promise<void> {
    const user = req.user!;
    const { skillName } = req.body as { skillName?: string };

    if (!skillName || typeof skillName !== 'string' || !skillName.trim()) {
        res.status(400).json({ error: 'skillName is required' });
        return;
    }

    const name = skillName.trim().toLowerCase();

    if (isGEPAAvailable()) {
        try {
            const result = await runGEPA(name);
            res.json({
                mode: 'gepa',
                skillName: name,
                improved: result.improved,
                elapsedSeconds: result.elapsed,
                summary: result.summary,
            });
        } catch (err) {
            const msg = err instanceof Error ? err.message : String(err);
            res.status(500).json({ error: msg });
        }
        return;
    }

    try {
        const result = await runSkillOptReflection(user.orgId, name);
        res.json(result);
    } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        res.status(500).json({ error: msg });
    }
}
