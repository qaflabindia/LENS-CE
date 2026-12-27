import { describe, expect, it } from 'vitest';
import { shouldClearCommandCenterSelection } from './agentCommandCenter.utils';

describe('shouldClearCommandCenterSelection', () => {
    it('preserves a deep-linked task that is absent from the delegated-task index', () => {
        expect(shouldClearCommandCenterSelection({
            selectedTaskId: 'sales-mis',
            requestedTaskId: 'sales-mis',
            existsInSessions: false,
            existsInDelegatedTasks: false,
            existsAsDirectTask: false,
        })).toBe(false);
    });

    it('clears a stale user selection when no route or index entry preserves it', () => {
        expect(shouldClearCommandCenterSelection({
            selectedTaskId: 'removed-task',
            requestedTaskId: null,
            existsInSessions: false,
            existsInDelegatedTasks: false,
            existsAsDirectTask: false,
        })).toBe(true);
    });
});
