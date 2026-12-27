import { describe, expect, it } from 'vitest';
import {
    formatAgentErrorForLlm,
    groundAgentErrorResult,
    redactAgentText,
    redactAgentValue,
} from './error-grounding.js';

describe('agent error grounding', () => {
    it('preserves the decisive cause while bounding evidence for the LLM', () => {
        const result = groundAgentErrorResult({
            ok: false,
            safeMessage: `Script failed — exit 1\nstderr:\n${'trace line\n'.repeat(500)}ModuleNotFoundError: No module named 'pandas'`,
            error: {
                code: 'SCRIPT_FAILED',
                message: 'Script failed',
                retryable: true,
            },
            stateChanged: false,
        }, {
            capabilityName: 'code_run_script',
            toolCallId: 'tool-1',
            turnIndex: 3,
            attempt: 1,
        });

        expect(result.diagnostic).toMatchObject({
            code: 'SCRIPT_FAILED',
            category: 'DEPENDENCY',
            stage: 'TOOL_EXECUTION',
            capabilityName: 'code_run_script',
            rootCause: "ModuleNotFoundError: No module named 'pandas'",
            retryable: true,
        });
        expect(result.diagnostic?.evidencePreview?.length ?? 0).toBeLessThanOrEqual(2_000);
        const packet = formatAgentErrorForLlm(result.diagnostic!);
        expect(packet).toContain('Cause: ModuleNotFoundError');
        expect(packet).toContain('Fingerprint:');
        expect(packet.length).toBeLessThan(3_500);
    });

    it('redacts credentials from nested diagnostics and tool inputs', () => {
        expect(redactAgentText('Authorization: Bearer abc.def.ghi sk-ant-secretsecret1234'))
            .not.toContain('abc.def.ghi');
        expect(redactAgentText('Authorization: Bearer abc.def.ghi sk-ant-secretsecret1234'))
            .not.toContain('sk-ant-secretsecret1234');
        expect(redactAgentValue({ apiKey: 'top-secret', nested: { password: 'hidden' } })).toEqual({
            apiKey: '[REDACTED]',
            nested: { password: '[REDACTED]' },
        });
    });
});
