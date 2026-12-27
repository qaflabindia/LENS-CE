/**
 * What the simulated human types when the agent stops before the task is done: a bare
 * "continue" first, then the original request again, as a person does when the
 * first nudge changes nothing.
 */
export function nudgeText(nudgesSent: number, originalRequest: string): string {
    return nudgesSent === 0 ? 'Please continue.' : `Yes, go ahead and do everything I asked: ${originalRequest}`;
}
