import { describe, expect, it } from 'vitest';
import { matchesCheckpointExpectation } from './checkpoint-expectation.js';

const activeSession = {
    taskId: 'task-1',
    status: 'BLOCKED',
    summary: {
        checkpointType: 'HUMAN_CHECKPOINT',
        pendingToolCallId: 'tool-1',
    },
};

describe('checkpoint expectation', () => {
    it('matches the exact active checkpoint and Mission', () => {
        expect(matchesCheckpointExpectation(activeSession, {
            checkpointId: 'tool-1',
            taskId: 'task-1',
        })).toBe(true);
    });

    it.each([
        [{ ...activeSession, status: 'QUEUED' }, 'tool-1', 'task-1'],
        [activeSession, 'tool-2', 'task-1'],
        [activeSession, 'tool-1', 'task-2'],
        [{ ...activeSession, summary: null }, 'tool-1', 'task-1'],
    ])('rejects stale or replaced authority state', (session, checkpointId, taskId) => {
        expect(matchesCheckpointExpectation(session, { checkpointId, taskId })).toBe(false);
    });
});
