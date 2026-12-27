export function shouldClearCommandCenterSelection(input: {
    selectedTaskId: string | null;
    requestedTaskId: string | null;
    existsInSessions: boolean;
    existsInDelegatedTasks: boolean;
    existsAsDirectTask: boolean;
}): boolean {
    return Boolean(
        input.selectedTaskId
        && !input.requestedTaskId
        && !input.existsInSessions
        && !input.existsInDelegatedTasks
        && !input.existsAsDirectTask,
    );
}
