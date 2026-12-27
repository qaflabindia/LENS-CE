export type CheckpointExpectation = {
    checkpointId: string;
    taskId: string;
};

type CheckpointSession = {
    taskId: string;
    status: string;
    summary: unknown;
};

export function matchesCheckpointExpectation(
    session: CheckpointSession,
    expectation: CheckpointExpectation,
): boolean {
    const summary = session.summary;
    const checkpointId = summary && typeof summary === 'object' && !Array.isArray(summary)
        ? Reflect.get(summary, 'pendingToolCallId')
        : undefined;
    return (
        session.status === 'BLOCKED'
        && session.taskId === expectation.taskId
        && checkpointId === expectation.checkpointId
    );
}
