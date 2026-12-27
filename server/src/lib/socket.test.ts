import { describe, expect, it, vi, beforeEach } from 'vitest';

const mockEmit = vi.fn();
const mockTo = vi.fn(() => ({ emit: mockEmit }));

vi.mock('socket.io', () => {
    return {
        Server: vi.fn().mockImplementation(function (this: any) {
            this.on = vi.fn();
            this.to = mockTo;
            return this;
        }),
    };
});

vi.mock('./prisma.js', () => ({
    default: {
        task: {
            findFirst: vi.fn(),
        },
        user: {
            findMany: vi.fn(),
        },
        teamMember: {
            findMany: vi.fn(),
        },
    },
}));

describe('Socket and Task Participant Services', () => {
    beforeEach(() => {
        vi.clearAllMocks();
    });

    describe('Socket Server Operations', () => {
        it('initializes socket and exposes getIO', async () => {
            const socketModule = await import('./socket.js');
            const fakeHttpServer = {} as any;
            const io = socketModule.initSocket(fakeHttpServer);
            expect(io).toBeDefined();
            expect(socketModule.getIO()).toBe(io);
        });

        it('emitToUser sends event to the user-scoped room', async () => {
            const socketModule = await import('./socket.js');
            socketModule.emitToUser('usr-123', 'TASK_UPDATED', { id: 'task-1' });

            expect(mockTo).toHaveBeenCalledWith('user:usr-123');
            expect(mockEmit).toHaveBeenCalledWith('TASK_UPDATED', { id: 'task-1' });
        });

        it('emitToOrganization sends event to the org-scoped room', async () => {
            const socketModule = await import('./socket.js');
            socketModule.emitToOrganization('org-456', 'TASK_CREATED', { id: 'task-2' });

            expect(mockTo).toHaveBeenCalledWith('org:org-456');
            expect(mockEmit).toHaveBeenCalledWith('TASK_CREATED', { id: 'task-2' });
        });
    });

    describe('Task Participant Resolution', () => {
        it('resolves creator, assignee, reviewer, and cluster admins for a task', async () => {
            const prisma = (await import('./prisma.js')).default;
            const { resolveParticipantsForTask } = await import('./task-participants.js');

            vi.mocked(prisma.task.findFirst).mockResolvedValueOnce({
                id: 'task-1',
                createdById: 'user-creator',
                assignedTo: 'user-assignee',
                reviewerId: 'user-reviewer',
                teamId: 'team-alpha',
            } as any);

            vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
                { id: 'admin-1' },
                { id: 'user-creator' }, // Duplicated to test deduplication
            ] as any);

            const participants = await resolveParticipantsForTask('task-1', 'org-1');
            expect(participants).toEqual(['user-creator', 'user-assignee', 'user-reviewer', 'admin-1']);
        });

        it('returns empty array if task is not found', async () => {
            const prisma = (await import('./prisma.js')).default;
            const { resolveParticipantsForTask } = await import('./task-participants.js');

            vi.mocked(prisma.task.findFirst).mockResolvedValueOnce(null);

            const participants = await resolveParticipantsForTask('nonexistent', 'org-1');
            expect(participants).toEqual([]);
        });

        it('caches participant resolution for session within TTL', async () => {
            const prisma = (await import('./prisma.js')).default;
            const { resolveParticipantsForSession } = await import('./task-participants.js');

            vi.mocked(prisma.task.findFirst).mockResolvedValueOnce({
                id: 'task-sess-1',
                createdById: 'user-creator',
                assignedTo: 'user-assignee',
                reviewerId: null,
                teamId: null,
            } as any);

            vi.mocked(prisma.user.findMany).mockResolvedValueOnce([
                { id: 'admin-global' },
            ] as any);

            const firstCall = await resolveParticipantsForSession('session-key-1', 'task-sess-1', 'org-1');
            expect(firstCall).toEqual(['user-creator', 'user-assignee', 'admin-global']);

            // Second call with same session key should hit cache and NOT call findFirst again
            const secondCall = await resolveParticipantsForSession('session-key-1', 'task-sess-1', 'org-1');
            expect(secondCall).toEqual(['user-creator', 'user-assignee', 'admin-global']);
            expect(prisma.task.findFirst).toHaveBeenCalledTimes(1);
        });

        it('emits events to all resolved task participants', async () => {
            const prisma = (await import('./prisma.js')).default;
            const { emitToTaskParticipants } = await import('./task-participants.js');

            vi.mocked(prisma.task.findFirst).mockResolvedValueOnce({
                id: 'task-event-1',
                createdById: 'user-a',
                assignedTo: 'user-b',
                reviewerId: null,
                teamId: null,
            } as any);

            vi.mocked(prisma.user.findMany).mockResolvedValueOnce([] as any);

            await emitToTaskParticipants('task-event-1', 'org-1', 'TASK_STEP_COMPLETED', { stepIndex: 2 });

            expect(mockTo).toHaveBeenCalledWith('user:user-a');
            expect(mockTo).toHaveBeenCalledWith('user:user-b');
            expect(mockEmit).toHaveBeenCalledWith('TASK_STEP_COMPLETED', { stepIndex: 2 });
        });
    });
});
