/**
 * Optional tool policy extensions, run by the tool-call loop on every call.
 *
 *   Middleware  The only place a tool's arguments may be rewritten. It runs
 *               before every check, so governance, the input guard and the
 *               hooks all judge the input that will actually execute.
 *   Hooks       Return a verdict on a call. A verdict can only tighten the
 *               decision (allow → ask → deny); it can never weaken a deny or
 *               turn an ask into an allow.
 *
 * Either one failing denies the call.
 *
 * The org hook reads declarative rules from organization.settings
 * .agentToolPolicies. They are data, never tenant code:
 *
 *   [{ "capability": "web_fetch", "decision": "deny", "reason": "...",
 *      "inputField": "url", "inputMatches": "^https://(?!docs\\.example\\.com/)" },
 *    { "toolset": "coding", "decision": "ask", "reason": "..." }]
 */

import type { AgentCapability, AgentCapabilityCall } from '../capabilities/capability.types.js';
import type { ToolCallDecision } from '../types.js';
import prisma from '../../lib/prisma.js';

export type ToolPolicyVerdict =
    | { kind: 'ask' }
    | { kind: 'deny'; reason: string; userHint: string };

export type ToolPolicyHook = (
    call: Readonly<AgentCapabilityCall>,
    capability: AgentCapability | undefined,
) => Promise<ToolPolicyVerdict | null>;

export type ToolInputMiddleware = (call: Readonly<AgentCapabilityCall>) => Promise<Record<string, unknown>>;

const STRICTNESS: Record<ToolCallDecision['kind'], number> = { allow: 0, ask: 1, deny: 2 };

export function tightenDecision(decision: ToolCallDecision, verdict: ToolPolicyVerdict | null): ToolCallDecision {
    return verdict && STRICTNESS[verdict.kind] > STRICTNESS[decision.kind] ? verdict : decision;
}

export interface OrgToolPolicyRule {
    capability?: string;
    toolset?: string;
    decision: 'deny' | 'ask';
    reason: string;
    inputField?: string;
    inputMatches?: RegExp;
}

export const MAX_ORG_TOOL_POLICY_RULES = 100;
const MAX_PATTERN_CHARS = 200;
const MAX_MATCHED_INPUT_CHARS = 2000;

/** The stored form of one rule, as an admin writes it. */
export interface StoredOrgToolPolicyRule {
    capability?: string;
    toolset?: string;
    decision: 'deny' | 'ask';
    reason: string;
    inputField?: string;
    inputMatches?: string;
}

const optionalString = (value: unknown): string | undefined => (
    typeof value === 'string' && value.trim() ? value.trim() : undefined
);

function checkRule(entry: unknown, index: number): { stored: StoredOrgToolPolicyRule; rule: OrgToolPolicyRule } | { error: string } {
    const raw = (entry && typeof entry === 'object' ? entry : {}) as Record<string, unknown>;
    const capability = optionalString(raw.capability);
    const toolset = optionalString(raw.toolset);
    const reason = optionalString(raw.reason);
    const inputField = optionalString(raw.inputField);
    const pattern = optionalString(raw.inputMatches);
    const decision = raw.decision;
    const problems: string[] = [];
    if (!capability && !toolset) problems.push('needs a capability or a toolset');
    if (decision !== 'deny' && decision !== 'ask') problems.push('decision must be "deny" or "ask"');
    if (!reason) problems.push('needs a reason');
    if (Boolean(inputField) !== Boolean(pattern)) problems.push('inputField and inputMatches go together');
    let inputMatches: RegExp | undefined;
    if (pattern) {
        if (pattern.length > MAX_PATTERN_CHARS) problems.push(`inputMatches is longer than ${MAX_PATTERN_CHARS} characters`);
        try {
            inputMatches = new RegExp(pattern);
        } catch {
            problems.push('inputMatches is not a valid pattern');
        }
    }
    if (problems.length > 0) return { error: `Rule ${index + 1}: ${problems.join('; ')}.` };
    const stored: StoredOrgToolPolicyRule = {
        ...(capability ? { capability } : {}),
        ...(toolset ? { toolset } : {}),
        decision: decision as 'deny' | 'ask',
        reason: reason as string,
        ...(inputField ? { inputField, inputMatches: pattern } : {}),
    };
    return { stored, rule: { capability, toolset, decision: stored.decision, reason: stored.reason, inputField, inputMatches } };
}

/** For saving: every rule must be well formed, or nothing is saved. */
export function validateOrgToolPolicies(raw: unknown): { ok: true; rules: StoredOrgToolPolicyRule[] } | { ok: false; errors: string[] } {
    if (!Array.isArray(raw)) return { ok: false, errors: ['rules must be a list.'] };
    if (raw.length > MAX_ORG_TOOL_POLICY_RULES) return { ok: false, errors: [`At most ${MAX_ORG_TOOL_POLICY_RULES} rules are allowed.`] };
    const checked = raw.map(checkRule);
    const errors = checked.flatMap((result) => ('error' in result ? [result.error] : []));
    return errors.length > 0
        ? { ok: false, errors }
        : { ok: true, rules: checked.flatMap((result) => ('stored' in result ? [result.stored] : [])) };
}

/** Stored org settings as read at run time. */
export function readStoredOrgToolPolicies(settings: unknown): StoredOrgToolPolicyRule[] {
    const raw = (settings as { agentToolPolicies?: unknown } | null)?.agentToolPolicies;
    return Array.isArray(raw) ? raw as StoredOrgToolPolicyRule[] : [];
}

/** For running: keeps the well-formed rules; a malformed one is dropped and logged, never applied loosely. */
export function parseOrgToolPolicies(settings: unknown): OrgToolPolicyRule[] {
    return readStoredOrgToolPolicies(settings).slice(0, MAX_ORG_TOOL_POLICY_RULES).flatMap((entry, index) => {
        const checked = checkRule(entry, index);
        if ('error' in checked) {
            console.warn(`[ToolPolicy] agentToolPolicies dropped. ${checked.error}`);
            return [];
        }
        return [checked.rule];
    });
}

function ruleApplies(rule: OrgToolPolicyRule, call: Readonly<AgentCapabilityCall>, capability: AgentCapability | undefined): boolean {
    if (rule.capability && rule.capability !== call.name) return false;
    if (rule.toolset && rule.toolset !== capability?.toolset) return false;
    if (rule.inputField && rule.inputMatches) {
        const value = call.input[rule.inputField];
        return typeof value === 'string' && rule.inputMatches.test(value.slice(0, MAX_MATCHED_INPUT_CHARS));
    }
    return true;
}

type OrgSettingsLoader = (orgId: string) => Promise<unknown>;

const loadOrgSettings: OrgSettingsLoader = async (orgId) => (
    await prisma.organization.findUnique({ where: { id: orgId }, select: { settings: true } })
)?.settings ?? null;

/** One hook per runner: an org's rules are read once and reused for that run. */
export function createOrgToolPolicyHook(loadSettings: OrgSettingsLoader = loadOrgSettings): ToolPolicyHook {
    const rulesByOrg = new Map<string, Promise<OrgToolPolicyRule[]>>();
    return async (call, capability) => {
        let rules = rulesByOrg.get(call.orgId);
        if (!rules) {
            rules = loadSettings(call.orgId).then(parseOrgToolPolicies).catch((error: unknown) => {
                rulesByOrg.delete(call.orgId);
                throw error;
            });
            rulesByOrg.set(call.orgId, rules);
        }
        let verdict: ToolPolicyVerdict | null = null;
        for (const rule of await rules) {
            if (!ruleApplies(rule, call, capability)) continue;
            if (rule.decision === 'deny') {
                return { kind: 'deny', reason: `Organization policy: ${rule.reason}`, userHint: rule.reason };
            }
            verdict = { kind: 'ask' };
        }
        return verdict;
    };
}
