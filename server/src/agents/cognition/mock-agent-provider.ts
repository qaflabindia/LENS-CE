import type { AgentRunEvent, AgentRunInput } from '../types.js';
import type { AgentProvider } from './agent-provider.js';

const now = () => new Date().toISOString();

/**
 * MockAgentProvider
 *
 * A test-only provider that replays pre-scripted event sequences. Supports
 * two scripting modes:
 *
 * 1. Single-turn (`scriptedEvents`): every call to `run()` replays the same
 *    list of events regardless of conversation history. Useful for unit tests
 *    that only need one provider turn.
 *
 * 2. Multi-turn (`turnScripts`): each call to `run()` replays the next script
 *    in the array, cycling back to the last entry once the array is exhausted.
 *    Use this mode to test the ToolCallLoopRunner acceptance criterion
 *    ("mock provider calls claim_task then submit_task across two turns").
 */
export class MockAgentProvider implements AgentProvider {
    readonly providerKey = 'mock';
    private turnIndex = 0;

    constructor(
        private readonly scriptedEvents: AgentRunEvent[] = [],
        private readonly turnScripts: AgentRunEvent[][] = [],
    ) {}

    async *run(input: AgentRunInput): AsyncIterable<AgentRunEvent> {
        // Pick the script for this turn
        const script = this.resolveScript();

        if (script.length > 0) {
            for (const event of script) {
                yield event;
            }
            return;
        }

        // Default no-op behaviour when no script is provided
        yield {
            type: 'status',
            status: 'RUNNING',
            message: `Mock agent started ${input.agentRole} run for task ${input.taskId}`,
            at: now(),
        };
        yield {
            type: 'text_delta',
            text: 'Mock provider completed without tool calls.',
            at: now(),
        };
        yield {
            type: 'done',
            response: {
                text: 'Mock provider completed without tool calls.',
                finishReason: 'mock_complete',
                usage: null,
                providerMetadata: {
                    providerKey: this.providerKey,
                    runId: input.runId,
                },
            },
            at: now(),
        };
    }

    private resolveScript(): AgentRunEvent[] {
        if (this.turnScripts.length > 0) {
            const idx = Math.min(this.turnIndex, this.turnScripts.length - 1);
            this.turnIndex++;
            return this.turnScripts[idx] ?? [];
        }
        return this.scriptedEvents;
    }
}
