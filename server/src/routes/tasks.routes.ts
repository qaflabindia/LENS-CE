import { Router } from 'express';
import { getMyTasks, getTeamTasks, getTeamInsights, getTaskDetail, updateTaskStatus, createRequest, batchUpdateTaskStatus, getMetrics, createBatchRequests, listAgentDelegations, getTaskSequence, saveTaskSequence, confirmTaskSequence, getTaskAgentOptions, delegateTaskToAgent, getAgentDelegationState, controlAgentDelegation, resumeSessionFromCheckpoint, listTaskFeedback, addTaskFeedback, completeTaskStep, reassignTask, reassignReviewer, reopenTask, markTaskStale, rateTask, updateTask, redactTask, setAgentAuthorityMode, setAutonomousWindow } from '../controllers/tasks.controller.js';
import { protect } from '../middleware/auth.middleware.js';

import { validate } from '../middleware/validation.middleware.js';
import { createTaskSchema, updateStatusSchema, batchStatusSchema, delegateTaskToAgentSchema, taskSequenceSchema, delegationAgentControlSchema, taskFeedbackSchema, completeTaskStepSchema, reassignTaskSchema, reassignReviewerSchema, reopenTaskSchema, markTaskStaleSchema } from '../schemas/task.schema.js';

const router = Router();

router.use(protect);

router.get('/', getMyTasks);
router.get('/metrics', getMetrics);
router.get('/team/:teamId', getTeamTasks);
router.get('/team/:teamId/insights', getTeamInsights);
router.post('/', validate(createTaskSchema), createRequest);
router.post('/batch', createBatchRequests);
router.get('/:id', getTaskDetail);
router.patch('/:id', updateTask);
router.get('/:id/sequence', getTaskSequence);
router.put('/:id/sequence', validate(taskSequenceSchema), saveTaskSequence);
router.patch('/:id/sequence/confirm', confirmTaskSequence);
router.get('/:id/agent-options', getTaskAgentOptions);
router.get('/:id/agent-delegations', listAgentDelegations);
router.post('/:id/agent-delegations', validate(delegateTaskToAgentSchema), delegateTaskToAgent);
router.post('/:id/delegate-agent', validate(delegateTaskToAgentSchema), delegateTaskToAgent);
router.get('/:id/agent-delegations/:delegationId/state', getAgentDelegationState);
router.post('/:id/agent-delegations/:delegationId/control', validate(delegationAgentControlSchema), controlAgentDelegation);
router.post('/:id/agent-delegations/:delegationId/resume-checkpoint', resumeSessionFromCheckpoint);

router.get('/:id/feedback', listTaskFeedback);
router.post('/:id/feedback', validate(taskFeedbackSchema), addTaskFeedback);
router.post('/:id/steps/:stepExecutionId/complete', validate(completeTaskStepSchema), completeTaskStep);
router.post('/:id/reassign', validate(reassignTaskSchema), reassignTask);
router.post('/:id/reassign-reviewer', validate(reassignReviewerSchema), reassignReviewer);
router.post('/:id/reopen', validate(reopenTaskSchema), reopenTask);
router.post('/:id/stale', validate(markTaskStaleSchema), markTaskStale);
router.post('/:id/rate', rateTask);
router.patch('/:id/status', validate(updateStatusSchema), updateTaskStatus);
router.patch('/:id/agent-authority-mode', setAgentAuthorityMode);
router.patch('/:id/autonomous-window', setAutonomousWindow);
router.post('/batch-status', validate(batchStatusSchema), batchUpdateTaskStatus);
router.delete('/:id', redactTask);

export default router;
