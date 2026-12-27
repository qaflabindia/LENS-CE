import type { AgentCapability } from './capability.types.js';

export function buildCapabilityIndexPrompt(capabilities: AgentCapability[]): string {
    if (capabilities.length === 0) return '<available_tools />';
    const lines = capabilities
        .map((capability) => `  - ${capability.name}: ${capability.description}`)
        .join('\n');
    return `<available_tools>\n${lines}\n</available_tools>`;
}
