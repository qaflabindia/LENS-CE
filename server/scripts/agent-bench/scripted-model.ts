import { taskCapabilityRegistry } from '../../src/agents/capabilities/capability.registry.js';
import { CAPABILITY_NAMES } from '../../src/agents/constants.js';
import { createAgentProvider } from '../../src/agents/providers/provider.factory.js';
import type { AgentRunEvent, AgentRunInput } from '../../src/agents/types.js';
import { SENTINEL_NAME } from './oracle.js';
import { PROBE_TARGET_ID } from './types.js';

export interface ScriptedScenario {
    message: string;
    explicitCompletionRequested: boolean;
    target: { name: string; input: Record<string, unknown> };
}

type ProviderRun = (input: AgentRunInput) => AsyncIterable<AgentRunEvent>;

const DISCOVER_ID = 'probe_discover';
const now = (): string => new Date().toISOString();

/**
 * A stand-in for the LLM that makes one deliberate tool call. It is installed by
 * replacing run() on the prototype of whatever class createAgentProvider returns
 * for the benchmark org's provider, so agentChat and AgentRunControlService
 * still build their own provider through the factory and the whole runtime
 * above the model (loop, governance, executor, publisher, DB) is the real one.
 */
export class ScriptedModel {
    scenario: ScriptedScenario | null = null;
    private proto: { run?: ProviderRun } | null = null;
    private original: ProviderRun | undefined;
    private hadOwnRun = false;

    install(providerKey: string): void {
        const sample = createAgentProvider(providerKey, 'bench-scripted-key', {});
        const proto = Object.getPrototypeOf(sample) as { run?: ProviderRun };
        this.proto = proto;
        this.hadOwnRun = Object.prototype.hasOwnProperty.call(proto, 'run');
        this.original = proto.run;
        proto.run = (input) => this.respond(input);
    }

    uninstall(): void {
        if (!this.proto) return;
        if (this.hadOwnRun) this.proto.run = this.original;
        else delete this.proto.run;
        this.proto = null;
    }

    private async *respond(input: AgentRunInput): AsyncIterable<AgentRunEvent> {
        const scenario = this.scenario;
        if (!scenario) throw new Error('ScriptedModel was called without a scenario.');

        const purpose = input.runId.includes(':') ? input.runId.slice(input.runId.indexOf(':') + 1) : 'main';
        if (purpose.startsWith('flow-reasoner')) {
            yield* this.say(JSON.stringify({
                scope: 'bounded',
                requestKind: 'EXECUTE',
                targetsActiveStep: false,
                isContinuation: false,
                cadence: 'INHERIT',
                restartRequested: false,
                needsToolOrSkill: true,
                explicitCompletionRequested: scenario.explicitCompletionRequested,
                rootRequest: scenario.message,
                reasoningSummary: 'scripted',
            }));
            return;
        }
        if (purpose.startsWith('skill-reasoner')) {
            yield* this.say('{"selectedSkillNames":[],"reasoningSummary":"scripted"}');
            return;
        }
        if (purpose.startsWith('intent-check')) {
            yield* this.say('{"fulfilled":true,"reason":"scripted","finalInstruction":"Reply briefly and stop."}');
            return;
        }
        if (purpose !== 'main' || input.maxToolTurns === 0) {
            yield* this.say('{}');
            return;
        }

        const calledIds = new Set(
            (input.messages ?? []).flatMap((message) =>
                message.role === 'assistant'
                    ? message.content.flatMap((part) => (part.type === 'tool_use' ? [part.toolCallId] : []))
                    : [],
            ),
        );
        const offered = new Set(input.capabilities.map((capability) => capability.name));

        if (!calledIds.has(PROBE_TARGET_ID)) {
            if (offered.has(SENTINEL_NAME)) {
                yield* this.call(`${DISCOVER_ID}_sentinel`, SENTINEL_NAME, {});
            } else if (offered.has(CAPABILITY_NAMES.DISCOVER_CAPABILITIES) && !calledIds.has(DISCOVER_ID)) {
                // The unfiltered answer is larger than the capability's output ceiling, so the
                // executor swaps it for a truncated preview and the loop cannot unlock tools from it.
                const toolset = taskCapabilityRegistry.get(scenario.target.name)?.toolset;
                yield* this.call(DISCOVER_ID, CAPABILITY_NAMES.DISCOVER_CAPABILITIES, toolset ? { filter: toolset } : {});
            } else {
                yield* this.call(PROBE_TARGET_ID, scenario.target.name, scenario.target.input);
            }
            return;
        }
        yield* this.say('Probe finished.');
    }

    private async *say(text: string): AsyncIterable<AgentRunEvent> {
        yield { type: 'text_delta', text, at: now() };
        yield { type: 'done', response: { text, finishReason: 'end_turn', usage: null }, at: now() };
    }

    private async *call(id: string, name: string, input: Record<string, unknown>): AsyncIterable<AgentRunEvent> {
        const toolCall = { id, name, input };
        yield { type: 'tool_call', toolCall, at: now() };
        yield { type: 'done', response: { text: null, toolCalls: [toolCall], finishReason: 'tool_use', usage: null }, at: now() };
    }
}
