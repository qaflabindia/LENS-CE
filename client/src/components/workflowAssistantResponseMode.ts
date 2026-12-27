export type AgentResponseMode = 'standard' | 'caveman' | 'mece';

export const isAgentResponseMode = (value: string | null): value is AgentResponseMode =>
    value === 'standard' || value === 'caveman' || value === 'mece';

export const responseModeStorageKey = (orgId: string) => `lens_agent_response_mode_v1_${orgId}`;

export const toggleAgentResponseMode = (
    current: AgentResponseMode,
    requested: Exclude<AgentResponseMode, 'standard'>,
): AgentResponseMode => current === requested ? 'standard' : requested;
