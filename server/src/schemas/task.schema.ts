import { z } from 'zod';
import { EXECUTION_CANDIDATE_KINDS } from '../agents/constants.js';

const DUE_TIME_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/;

export const createTaskSchema = z.object({
    body: z.object({
        title: z.string().min(3, 'Title is too short'),
        projectId: z.string().min(1, 'Project ID is required'),
        type: z.enum(['SLA', 'ADHOC', 'PROJECT', 'CALL', 'MEETING', 'TRAINING', 'DOWNTIME']),
        priority: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
        standardQty: z.number().min(1).optional(),
        standardTime: z.number().min(1).optional(),
        scheduledDate: z.string().datetime().optional(),
        dueDate: z.string().datetime().optional().nullable(),
        endDate: z.string().datetime().optional().nullable(),
        description: z.string().optional(),
        narration: z.string().optional(),
        assignedTo: z.string().uuid('Assignment is mandatory').optional().nullable(),
        reviewerId: z.string().uuid('Invalid reviewer ID').optional().nullable(),
        frequency: z.string().optional(),
        dueTime: z.string().regex(DUE_TIME_REGEX, 'dueTime must be in HH:mm format').optional().nullable(),
    })
});

export const updateStatusSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        status: z.enum(['PENDING', 'IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED', 'CANCELLED', 'ON_HOLD']),
        actualHours: z.number().min(0).optional(),
        actualQty: z.number().min(0).optional(),
        errorQty: z.number().min(0).optional(),
        errorType: z.enum(['SELF_CORRECTION', 'CLIENT_REPORTED']).optional(),
        narration: z.string().optional(),
        holdReason: z.string().min(2).optional(),
    })
});

export const batchStatusSchema = z.object({
    body: z.object({
        ids: z.array(z.string().uuid('Invalid task ID')).min(1),
        status: z.enum(['PENDING', 'IN_PROGRESS', 'PENDING_REVIEW', 'COMPLETED', 'CANCELLED', 'ON_HOLD']),
    })
});

export const reassignTaskSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        assignedTo: z.string().uuid('Invalid assignee ID'),
        reviewerId: z.string().uuid('Invalid reviewer ID').optional().nullable(),
        reason: z.string().min(2, 'Reason is required'),
    }),
});

export const reassignReviewerSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        reviewerId: z.string().uuid('Invalid reviewer ID'),
        reason: z.string().min(2, 'Reason is required'),
    }),
});

export const reopenTaskSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        reason: z.string().min(2, 'Reason is required'),
        assignedTo: z.string().uuid('Invalid assignee ID').optional().nullable(),
        reviewerId: z.string().uuid('Invalid reviewer ID').optional().nullable(),
        continueFromCheckpoint: z.boolean().optional().default(false),
    }),
});

export const markTaskStaleSchema = z.object({
    params: z.object({
        id: z.string().min(1, 'Task ID is required'),
    }),
    body: z.object({
        reason: z.string().min(2, 'Reason is required').max(1000, 'Reason is too long'),
    }),
});

export const taskFeedbackSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        message: z.string().min(2, 'Feedback is too short'),
    }),
});

export const completeTaskStepSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
        stepExecutionId: z.string().uuid('Invalid step execution ID'),
    }),
    body: z.object({
        outputSummary: z.string().optional().nullable(),
        evidence: z.any().optional().nullable(),
    }),
});

export const delegateTaskToAgentSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        targetAgentRole: z.enum(['DOER', 'REVIEWER']),
        sequenceStepId: z.string().uuid('Invalid sequence step ID').optional().nullable(),
        candidateKind: z.enum(EXECUTION_CANDIDATE_KINDS),
        personaId: z.string().uuid('Invalid persona ID').optional().nullable(),
        agentProviderConfigId: z.string().uuid('Invalid agent provider config ID').optional().nullable(),
        candidateLabel: z.string().min(2).optional().nullable(),
        stepNarration: z.string().optional().nullable(),
        metadata: z.record(z.string(), z.any()).optional(),
    })
});

export const taskSequenceSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
    }),
    body: z.object({
        title: z.string().min(3).optional().nullable(),
        description: z.string().optional().nullable(),
        processNarration: z.string().optional().nullable(),
        llmPromptInput: z.string().optional().nullable(),
        windowStartAt: z.string().datetime().optional().nullable(),
        heartbeatIntervalHours: z.number().int().min(1).max(24).optional().nullable(),
        steps: z.array(z.object({
            id: z.string().optional(),
            title: z.string().min(2, 'Step title is too short'),
            description: z.string().optional().nullable(),
            actorType: z.enum(['HUMAN', 'AGENT', 'MIXED']),
            actorRole: z.enum(['DOER', 'REVIEWER']).optional().nullable(),
            candidateKind: z.enum(EXECUTION_CANDIDATE_KINDS).optional().nullable(),
            stepMode: z.enum(['EXECUTE', 'REVIEW', 'APPROVAL', 'HANDOFF']),
            metadata: z.object({
                plannedUserId: z.string().uuid('Invalid planned user ID').optional().nullable(),
                executionPattern: z.enum(['SEQUENTIAL', 'PARALLEL']).optional().nullable(),
                dependsOnStepId: z.string().optional().nullable(),
                dependsOnStepIds: z.array(z.string()).optional().nullable(),
                blockedBy: z.array(z.string()).optional().nullable(),
                delegationNotes: z.string().optional().nullable(),
            }).passthrough().optional().nullable(),
            sipoc: z.object({
                supplier: z.object({
                    type: z.enum(['user', 'system', 'team', 'process_step']),
                    label: z.string().min(1),
                    stepRef: z.string().optional().nullable(),
                }),
                inputs: z.array(z.string().min(1)).min(1),
                outputs: z.array(z.string().min(1)).min(1),
                customer: z.object({
                    type: z.enum(['user', 'system', 'team', 'process_step']),
                    label: z.string().min(1),
                    stepRef: z.string().optional().nullable(),
                }),
            }).optional().nullable(),
        })).min(1, 'At least one sequence step is required'),
    }),
});

export const delegationAgentControlSchema = z.object({
    params: z.object({
        id: z.string().uuid('Invalid task ID'),
        delegationId: z.string().uuid('Invalid delegation ID'),
    }),
    body: z.object({
        action: z.enum(['pause', 'resume', 'stop']),
    }),
});
