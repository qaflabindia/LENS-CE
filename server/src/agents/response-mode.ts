export type AgentResponseMode = 'standard' | 'caveman' | 'mece';

export type AgentResponseModeResolution =
    | { ok: true; mode: AgentResponseMode }
    | { ok: false; error: string };

export function resolveAgentResponseMode(
    cavemanMode: unknown,
    meceMode: unknown,
): AgentResponseModeResolution {
    const cavemanEnabled = cavemanMode === true;
    const meceEnabled = meceMode === true;
    if (cavemanEnabled && meceEnabled) {
        return { ok: false, error: 'MECE and Caveman modes cannot be active together.' };
    }
    if (meceEnabled) return { ok: true, mode: 'mece' };
    if (cavemanEnabled) return { ok: true, mode: 'caveman' };
    return { ok: true, mode: 'standard' };
}

export function composeAgentResponseModePrompt(basePrompt: string, skillBody?: string | null): string {
    return skillBody ? `${basePrompt}\n\n---\n${skillBody}` : basePrompt;
}
