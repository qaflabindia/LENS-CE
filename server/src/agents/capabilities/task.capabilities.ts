import { CAPABILITY_NAMES } from '../constants.js';
import type { AgentCapability, JsonSchemaObject } from './capability.types.js';

const objectSchema = (
    properties: Record<string, JsonSchemaObject>,
    required: string[] = [],
): JsonSchemaObject => ({
    type: 'object',
    properties,
    required,
    additionalProperties: false,
});

const optionalString = (description: string): JsonSchemaObject => ({
    type: 'string',
    description,
});

export const TASK_CAPABILITIES: AgentCapability[] = [
    {
        name: CAPABILITY_NAMES.CLAIM_TASK,
        description: 'Claim the assigned LENS task before beginning agent execution.',
        inputSchema: objectSchema({}),
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    {
        name: CAPABILITY_NAMES.SUBMIT_TASK,
        description: 'Submit completed Doer work for reviewer validation with evidence and measured effort.',
        inputSchema: objectSchema({
            actualHours: {
                type: 'number',
                description: 'Actual hours spent by the agent lane.',
            },
            actualQty: {
                type: 'number',
                description: 'Completed quantity for the task.',
            },
            narration: optionalString('Concise execution narration and evidence summary.'),
            output: optionalString('Optional structured or textual output produced by the agent.'),
            errorType: {
                type: 'string',
                enum: ['SELF_CORRECTION', 'CLIENT_REPORTED'],
                description: 'Optional error classification when completed quantity differs from the standard quantity.',
            },
        }, ['actualHours', 'actualQty']),
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    {
        name: CAPABILITY_NAMES.APPROVE_TASK,
        description: 'Approve a task that is pending review.',
        inputSchema: objectSchema({
            feedback: optionalString('Optional reviewer feedback or approval note.'),
        }),
        allowedRoles: ['REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        requiresHumanCheckpoint: true,
        riskLevel: 'ADMIN',
        toolset: 'review',
    },
    {
        name: CAPABILITY_NAMES.REJECT_TASK,
        description: 'Reject a pending-review task and send it back for work with feedback.',
        inputSchema: objectSchema({
            feedback: optionalString('Reviewer feedback explaining what must be corrected.'),
        }),
        allowedRoles: ['REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        requiresHumanCheckpoint: true,
        riskLevel: 'ADMIN',
        toolset: 'review',
    },
    {
        name: CAPABILITY_NAMES.REQUEST_REWORK,
        description: 'Request rework on a pending-review task. This is a reviewer-facing alias for reject-with-feedback semantics.',
        inputSchema: objectSchema({
            feedback: optionalString('Concrete rework instructions.'),
        }),
        allowedRoles: ['REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        requiresHumanCheckpoint: true,
        riskLevel: 'ADMIN',
        toolset: 'review',
        metadata: {
            executionAlias: CAPABILITY_NAMES.REJECT_TASK,
        },
    },
    {
        name: CAPABILITY_NAMES.HEARTBEAT,
        description: 'Record liveness and progress without changing task status.',
        inputSchema: objectSchema({
            message: optionalString('Brief progress or liveness message.'),
            progressPct: {
                type: 'number',
                description: 'Optional percent progress from 0 to 100.',
            },
            workingMemory: {
                type: 'string',
                description: 'Optional continuation notes for future turns or resumed sessions. Max 2000 characters.',
                maxLength: 2000,
            },
        }),
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'observability',
    },
    {
        name: CAPABILITY_NAMES.LOG_EVENT,
        description: 'Append an auditable agent event to the task timeline.',
        inputSchema: objectSchema({
            eventType: optionalString('Event type, such as PROGRESS, BLOCKED, or NOTE.'),
            message: optionalString('Human-readable event message.'),
            payload: {
                type: 'object',
                description: 'Optional structured event payload.',
                additionalProperties: true,
            },
        }, ['eventType']),
        allowedRoles: ['RECEIVER', 'DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'observability',
    },
    {
        name: CAPABILITY_NAMES.QUERY_TASKS,
        description: 'Query visible LENS tasks using structured filters such as date range, status, queue state, and whether to include active in-progress work.',
        inputSchema: objectSchema({
            dateFrom: optionalString('Optional ISO datetime lower bound for scheduledDate or dueDate.'),
            dateTo: optionalString('Optional ISO datetime upper bound for scheduledDate or dueDate.'),
            dateField: {
                type: 'string',
                enum: ['scheduledDate', 'dueDate', 'scheduledOrDue'],
                description: 'Which task date field to filter. Defaults to scheduledOrDue.',
            },
            status: {
                type: 'string',
                enum: ['PENDING', 'IN_PROGRESS', 'REVIEW', 'COMPLETED', 'CANCELLED', 'PENDING_REVIEW', 'ON_HOLD'],
                description: 'Optional task status filter.',
            },
            queueState: {
                type: 'string',
                enum: ['ASSIGNEE_QUEUE', 'PICKED_UP', 'IN_REVIEW', 'REWORK', 'ON_HOLD', 'COMPLETED', 'CANCELLED'],
                description: 'Optional task queue state filter.',
            },
            includeInProgress: {
                type: 'boolean',
                description: 'When true, include current in-progress work even if it falls outside the date range.',
            },
            limit: {
                type: 'integer',
                description: 'Maximum number of tasks to return. Defaults to 20, max 50.',
                minimum: 1,
                maximum: 50,
            },
        }),
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: true,
        mutatesTask: false,
        riskLevel: 'READ',
        toolset: 'workforce',
        maxOutputChars: 12000,
    },
    {
        name: CAPABILITY_NAMES.HOLD_TASK,
        description: 'Place the task on hold when execution cannot proceed without human intervention or external clarification.',
        inputSchema: objectSchema({
            reason: optionalString('Concise reason why the task is being placed on hold.'),
        }, ['reason']),
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: true,
        riskLevel: 'WRITE',
        toolset: 'lifecycle',
    },
    {
        name: CAPABILITY_NAMES.SUBMIT_VISUAL_EVIDENCE,
        description: 'Attach a visual evidence artifact (screenshot, diagram, image) to the task timeline with a signed hash.',
        inputSchema: objectSchema({
            imageUrl: {
                type: 'string',
                description: 'URL or data URI of the visual evidence.',
            },
            description: optionalString('Human-readable description of what the evidence shows.'),
            hash: optionalString('Optional SHA-256 hash of the image for integrity verification.'),
        }, ['imageUrl', 'description']),
        allowedRoles: ['DOER', 'REVIEWER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'evidence',
        maxOutputChars: 512,
    },
    {
        name: CAPABILITY_NAMES.DELEGATE_STEPS,
        description:
            'Delegate the current task\'s workflow steps to parallel sub-agent sessions. ' +
            'Each entry in `steps` spawns an independent agent bound to that TaskRunStepExecution. ' +
            'The current session will suspend (BLOCKED) until all step agents reach a terminal state, ' +
            'then automatically resume with a summary of their outcomes. ' +
            'Use only when the task has pre-created TaskRunStepExecution records that need agent execution.',
        inputSchema: objectSchema({
            runId: {
                type: 'string',
                description: 'The TaskRun ID that owns the step executions.',
            },
            steps: {
                type: 'array',
                description: 'List of step agents to spawn in parallel.',
                items: {
                    type: 'object',
                    properties: {
                        stepExecutionId: {
                            type: 'string',
                            description: 'The TaskRunStepExecution ID to bind this agent session to.',
                        },
                        role: {
                            type: 'string',
                            enum: ['DOER', 'REVIEWER'],
                            description: 'The agent role for this step.',
                        },
                        prompt: {
                            type: 'string',
                            description: 'Optional override prompt for this step agent.',
                        },
                    },
                    required: ['stepExecutionId', 'role'],
                    additionalProperties: false,
                },
            },
        }, ['runId', 'steps']),
        allowedRoles: ['DOER'],
        idempotent: false,
        mutatesTask: false,
        riskLevel: 'WRITE',
        toolset: 'delegation',
    },
];
