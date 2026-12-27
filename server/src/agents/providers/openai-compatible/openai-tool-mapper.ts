import type { AgentCapability } from '../../capabilities/capability.types.js';

export interface OpenAITool {
    type: 'function';
    function: {
        name: string;
        description: string;
        parameters: Record<string, unknown>;
    };
}

export const mapCapabilitiesToOpenAITools = (capabilities: AgentCapability[]): OpenAITool[] =>
    capabilities.map((cap) => ({
        type: 'function',
        function: {
            name: cap.name,
            description: cap.description,
            parameters: cap.inputSchema as Record<string, unknown>,
        },
    }));
