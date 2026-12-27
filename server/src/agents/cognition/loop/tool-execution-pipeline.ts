import type { ToolCallDecision } from '../../types.js';
import type { AgentCapability, AgentCapabilityCall, AgentCapabilityResult } from '../../capabilities/capability.types.js';
import type { LensCapabilityExecutorService, CapabilityExecutionContext } from '../../collaboration/lens-capability-executor.service.js';
import { tightenDecision, type ToolInputMiddleware, type ToolPolicyHook } from '../../governance/tool-policy-hooks.js';
import type { ToolLoopGovernance } from './loop-types.js';
import { CapabilityExecutionInterrupted } from './tool-routing.js';
import { describeError } from './tool-loop-budget.js';

export async function decideToolCall(
    requested: AgentCapabilityCall,
    offeredCapabilityNames: ReadonlySet<string>,
    lazilyHiddenCapabilityNames: ReadonlySet<string>,
    runCapabilities: readonly AgentCapability[],
    governance: ToolLoopGovernance | undefined,
    inputMiddleware: ToolInputMiddleware[],
    policyHooks: ToolPolicyHook[],
): Promise<{ call: AgentCapabilityCall; decision: ToolCallDecision }> {
    const refuse = (call: AgentCapabilityCall, reason: string) => ({
        call,
        decision: { kind: 'deny', reason, userHint: 'No action needed from the user.' } as const,
    });
    let call = requested;
    for (const middleware of inputMiddleware) {
        try {
            call = { ...call, input: await middleware(call) };
        } catch (error: unknown) {
            return refuse(call, `LENS could not prepare this input, so ${call.name} did not run: ${describeError(error)}`);
        }
    }

    let decision: ToolCallDecision = governance
        ? await governance.evaluateTool(call)
        : { kind: 'allow' };
    if (decision.kind === 'deny') return { call, decision };
    if (offeredCapabilityNames.has(call.name) || lazilyHiddenCapabilityNames.has(call.name)) {
        const capability = runCapabilities.find((candidate) => candidate.name === call.name);
        const refusal = capability?.inputGuard
            ? await capability.inputGuard(call).catch((error: unknown) => (
                `LENS could not check this input, so ${call.name} did not run: ${describeError(error)}`
            ))
            : null;
        if (refusal) return refuse(call, refusal);
        for (const hook of policyHooks) {
            try {
                decision = tightenDecision(decision, await hook(Object.freeze({ ...call, input: Object.freeze(structuredClone(call.input)) }), capability));
            } catch (error: unknown) {
                return refuse(call, `LENS could not check the organization's tool policy, so ${call.name} did not run: ${describeError(error)}`);
            }
            if (decision.kind === 'deny') break;
        }
        return { call, decision };
    }
    const available = [...offeredCapabilityNames].sort().slice(0, 80).join(', ');
    return refuse(call, `"${call.name}" isn't accessible right now. What you can use at this point: ${available || '(nothing yet — check discover_capabilities or list_shared_files first)'}.`);
}

export async function executeCapability(
    executor: LensCapabilityExecutorService,
    call: AgentCapabilityCall,
    ctx: CapabilityExecutionContext,
    signal: AbortSignal | undefined,
    capabilityTimeoutMs: number,
    actionIdempotencyKey?: string,
): Promise<AgentCapabilityResult> {
    if (signal?.aborted) {
        throw new CapabilityExecutionInterrupted('CAPABILITY_CANCELLED', 'Capability execution was cancelled before it started.');
    }

    const controller = new AbortController();
    const forwardAbort = () => controller.abort(signal?.reason);
    signal?.addEventListener('abort', forwardAbort, { once: true });
    const timeout = setTimeout(() => controller.abort('CAPABILITY_TIMEOUT'), capabilityTimeoutMs);
    const interrupted = new Promise<never>((_resolve, reject) => {
        controller.signal.addEventListener('abort', () => {
            const timedOut = controller.signal.reason === 'CAPABILITY_TIMEOUT';
            reject(new CapabilityExecutionInterrupted(
                timedOut ? 'CAPABILITY_TIMEOUT' : 'CAPABILITY_CANCELLED',
                timedOut
                    ? `Capability exceeded its ${capabilityTimeoutMs}ms execution deadline.`
                    : 'Capability execution was cancelled.',
            ));
        }, { once: true });
    });

    try {
        return await Promise.race([
            executor.execute(call, {
                ...ctx,
                signal: controller.signal,
                actionIdempotencyKey,
            }),
            interrupted,
        ]);
    } finally {
        clearTimeout(timeout);
        signal?.removeEventListener('abort', forwardAbort);
    }
}
