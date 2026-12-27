import type { AgentRunEvent, AgentRunInput } from '../types.js';

export interface AgentProvider {
    readonly providerKey: string;
    run(input: AgentRunInput): AsyncIterable<AgentRunEvent>;
    cancel?(runId: string): Promise<void>;
}
