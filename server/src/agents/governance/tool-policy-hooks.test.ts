import { describe, expect, it, vi } from 'vitest';
import type { AgentCapability, AgentCapabilityCall } from '../capabilities/capability.types.js';
import {
    MAX_ORG_TOOL_POLICY_RULES, createOrgToolPolicyHook, parseOrgToolPolicies, tightenDecision, validateOrgToolPolicies,
} from './tool-policy-hooks.js';

const call = (name: string, input: Record<string, unknown> = {}): AgentCapabilityCall => ({
    id: 'call-1', name, input, orgId: 'org-1', taskId: 'task-1', agentRole: 'DOER', workspaceRootId: 'workspace',
});
const capability = (name: string, toolset: string) => ({ name, toolset } as AgentCapability);
const DENY = { kind: 'deny', reason: 'No.', userHint: 'Ask an admin.' } as const;

describe('tightenDecision', () => {
    it('only ever moves towards deny', () => {
        expect(tightenDecision({ kind: 'allow' }, { kind: 'ask' })).toEqual({ kind: 'ask' });
        expect(tightenDecision({ kind: 'ask' }, DENY)).toEqual(DENY);
        expect(tightenDecision(DENY, { kind: 'ask' })).toEqual(DENY);
        expect(tightenDecision({ kind: 'ask' }, null)).toEqual({ kind: 'ask' });
    });
});

describe('parseOrgToolPolicies', () => {
    it('keeps well-formed rules and drops malformed ones', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const rules = parseOrgToolPolicies({ agentToolPolicies: [
            { capability: 'web_fetch', decision: 'deny', reason: 'No browsing.' },
            { toolset: 'coding', decision: 'ask', reason: 'Check code changes.', inputField: 'filePath', inputMatches: '\\.sql$' },
            { capability: 'web_fetch', decision: 'allow', reason: 'Hooks never allow.' },
            { decision: 'deny', reason: 'Matches nothing.' },
            { capability: 'web_fetch', decision: 'deny' },
            { capability: 'web_fetch', decision: 'deny', reason: 'Bad pattern.', inputField: 'url', inputMatches: '(' },
            { capability: 'web_fetch', decision: 'deny', reason: 'Field without pattern.', inputField: 'url' },
        ] });
        expect(rules.map((rule) => rule.reason)).toEqual(['No browsing.', 'Check code changes.']);
        expect(warn).toHaveBeenCalledTimes(5);
        warn.mockRestore();
    });

    it('reads no rules from settings without agentToolPolicies', () => {
        expect(parseOrgToolPolicies(null)).toEqual([]);
        expect(parseOrgToolPolicies({ modelTier: 'STANDARD' })).toEqual([]);
    });
});

describe('createOrgToolPolicyHook', () => {
    const settings = { agentToolPolicies: [
        { capability: 'web_fetch', decision: 'deny', reason: 'Only the docs site.', inputField: 'url', inputMatches: '^(?!https://docs\\.example\\.com/)' },
        { toolset: 'coding', decision: 'ask', reason: 'Code changes need a look.' },
    ] };

    it('applies deny and ask rules by capability, toolset and input', async () => {
        const hook = createOrgToolPolicyHook(async () => settings);
        expect(await hook(call('web_fetch', { url: 'https://evil.example.net/' }), capability('web_fetch', 'internet')))
            .toEqual({ kind: 'deny', reason: 'Organization policy: Only the docs site.', userHint: 'Only the docs site.' });
        expect(await hook(call('web_fetch', { url: 'https://docs.example.com/api' }), capability('web_fetch', 'internet'))).toBeNull();
        expect(await hook(call('code_write_file'), capability('code_write_file', 'coding'))).toEqual({ kind: 'ask' });
        expect(await hook(call('read_shared_file'), capability('read_shared_file', 'data'))).toBeNull();
    });

    it('reads each org once per hook and retries after a failed read', async () => {
        const load = vi.fn()
            .mockRejectedValueOnce(new Error('database unavailable'))
            .mockResolvedValue(settings);
        const hook = createOrgToolPolicyHook(load);
        await expect(hook(call('code_write_file'), capability('code_write_file', 'coding'))).rejects.toThrow('database unavailable');
        await hook(call('code_write_file'), capability('code_write_file', 'coding'));
        await hook(call('code_search'), capability('code_search', 'coding'));
        expect(load).toHaveBeenCalledTimes(2);
    });
});

describe('validateOrgToolPolicies', () => {
    it('accepts well-formed rules and stores only their known fields', () => {
        expect(validateOrgToolPolicies([
            { capability: ' web_fetch ', decision: 'deny', reason: 'No browsing.', note: 'dropped' },
            { toolset: 'coding', decision: 'ask', reason: 'Check SQL.', inputField: 'filePath', inputMatches: '\\.sql$' },
        ])).toEqual({ ok: true, rules: [
            { capability: 'web_fetch', decision: 'deny', reason: 'No browsing.' },
            { toolset: 'coding', decision: 'ask', reason: 'Check SQL.', inputField: 'filePath', inputMatches: '\\.sql$' },
        ] });
        expect(validateOrgToolPolicies([])).toEqual({ ok: true, rules: [] });
    });

    it('rejects the whole list, naming each bad rule', () => {
        const result = validateOrgToolPolicies([
            { capability: 'web_fetch', decision: 'deny', reason: 'Fine.' },
            { decision: 'allow' },
            { capability: 'web_fetch', decision: 'deny', reason: 'Bad.', inputField: 'url', inputMatches: '(' },
            { capability: 'web_fetch', decision: 'deny', reason: 'Long.', inputField: 'url', inputMatches: 'a'.repeat(201) },
        ]);
        expect(result.ok).toBe(false);
        expect(!result.ok && result.errors).toEqual([
            'Rule 2: needs a capability or a toolset; decision must be "deny" or "ask"; needs a reason.',
            'Rule 3: inputMatches is not a valid pattern.',
            'Rule 4: inputMatches is longer than 200 characters.',
        ]);
    });

    it('rejects anything but a list of at most the rule limit', () => {
        expect(validateOrgToolPolicies({ capability: 'web_fetch' }).ok).toBe(false);
        const tooMany = Array.from({ length: MAX_ORG_TOOL_POLICY_RULES + 1 }, () => ({ capability: 'web_fetch', decision: 'ask', reason: 'r' }));
        expect(validateOrgToolPolicies(tooMany).ok).toBe(false);
    });
});

