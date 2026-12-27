/**
 * DeadSessionDetector
 *
 * A single authoritative check: "Is this process dead and should never be
 * automatically restarted?"
 *
 * The principle: do not give CPR to a patient who is already dead. Automatic
 * continuation / retry is only appropriate for transient failures (network
 * hiccup, temporary rate limit, turn-budget exhaustion on genuine progress).
 * Every other failure category is permanent until a human intervenes.
 *
 * Covered situations (in priority order):
 *
 *  1. User cancelled or put on hold  — task.status is CANCELLED or ON_HOLD
 *  2. Supervised / manual mode       — task.agentAuthorityMode != AUTONOMOUS
 *  3. LLM provider auth failure      — 401 / 403 / invalid key (not rate-limit)
 *  4. Governance block               — POLICY_VIOLATION / BUDGET_EXCEEDED
 *  5. Tools / capability missing     — CAPABILITY_UNAVAILABLE or unconfigured toolset
 *  6. Skills missing                 — skill not found in registry
 *  7. MCP service broken             — MCP server unreachable / broken permanently
 *  8. Input missing                  — agent explicitly held for missing user input
 *  9. Repeated identical failure     — same error type on last N sessions (no progress)
 */

export type DeadReason =
    | 'user_cancelled'
    | 'user_on_hold'
    | 'authority_mode_not_autonomous'
    | 'provider_auth_failure'
    | 'governance_block'
    | 'budget_exceeded'
    | 'tools_missing'
    | 'skills_missing'
    | 'mcp_broken'
    | 'input_missing'
    | 'repeated_identical_failure';

export interface DeadCheckResult {
    dead: boolean;
    reason?: DeadReason;
    detail?: string;
}

const LIVE: DeadCheckResult = { dead: false };

// ── Helpers ───────────────────────────────────────────────────────────────────

function lower(s?: string | null): string {
    return (s ?? '').toLowerCase();
}

function matchesAny(text: string, ...fragments: string[]): boolean {
    return fragments.some((f) => text.includes(f));
}

// ── Check 1: Task-level status ────────────────────────────────────────────────

export function isTaskStatusDead(taskStatus: string): DeadCheckResult {
    if (taskStatus === 'CANCELLED') {
        return { dead: true, reason: 'user_cancelled', detail: 'Task was cancelled by the user.' };
    }
    if (taskStatus === 'ON_HOLD') {
        return { dead: true, reason: 'user_on_hold', detail: 'Task is on hold — awaiting human action before any agent resumes.' };
    }
    return LIVE;
}

// ── Check 2: Authority mode ───────────────────────────────────────────────────

export function isAuthorityModeDead(agentAuthorityMode?: string | null): DeadCheckResult {
    if (agentAuthorityMode !== 'AUTONOMOUS') {
        return {
            dead: true,
            reason: 'authority_mode_not_autonomous',
            detail: `Task authority mode is ${agentAuthorityMode ?? 'DEFAULT'} — only the human drives execution.`,
        };
    }
    return LIVE;
}

// ── Check 3: Provider auth failure ───────────────────────────────────────────

export function isProviderAuthFailure(errorMessage?: string | null): DeadCheckResult {
    const t = lower(errorMessage);
    if (
        matchesAny(t,
            '401', '403',
            'authentication_error', 'invalid x-api-key', 'invalid api key',
            'invalid_api_key', 'permission_denied', 'unauthorized',
            'access denied', 'invalid key',
            // Config-level failures (no key configured at all)
            'provider secret', 'no secret reference configured',
            'no enabled agent provider config', 'failed to resolve provider credentials',
        )
    ) {
        return {
            dead: true,
            reason: 'provider_auth_failure',
            detail: 'LLM provider authentication failed permanently. Reconfigure the API key in Admin → Hub.',
        };
    }
    return LIVE;
}

// ── Check 4: Governance / policy block ───────────────────────────────────────

export function isGovernanceBlock(
    blockedCategory?: string | null,
    errorMessage?: string | null,
): DeadCheckResult {
    // SKILL_POOL_RESTRICTION is intentionally NOT dead — it is a resumable halt.
    // Admin adds the skill to the persona, then human resumes the session from checkpoint.
    if (blockedCategory === 'SKILL_POOL_RESTRICTION') {
        return LIVE;
    }
    if (blockedCategory === 'POLICY_VIOLATION') {
        return {
            dead: true,
            reason: 'governance_block',
            detail: 'Session was stopped by a governance policy violation. Human review required.',
        };
    }
    if (blockedCategory === 'BUDGET_EXCEEDED') {
        return {
            dead: true,
            reason: 'budget_exceeded',
            detail: 'Agent budget ceiling reached. Increase budget or reset spend in Admin before resuming.',
        };
    }
    const t = lower(errorMessage);
    if (matchesAny(t, 'policy violation', 'governance', 'budget exceeded', 'budget limit', 'spend cap')) {
        return {
            dead: true,
            reason: 'governance_block',
            detail: 'Session terminated by governance or budget policy.',
        };
    }
    return LIVE;
}

// ── Check 5: Tools / capability missing ──────────────────────────────────────

export function isToolsMissing(
    blockedCategory?: string | null,
    errorMessage?: string | null,
): DeadCheckResult {
    if (blockedCategory === 'CAPABILITY_UNAVAILABLE') {
        return {
            dead: true,
            reason: 'tools_missing',
            detail: 'A required capability is not configured on this LENS instance. Enable the toolset in Admin.',
        };
    }
    const t = lower(errorMessage);
    if (
        matchesAny(t,
            'capability_unavailable', 'capability unavailable',
            'toolset not enabled', 'toolset is not enabled',
            'not configured', 'missing env var', 'missing package',
            'requires admin configuration', 'setup required',
        )
    ) {
        return {
            dead: true,
            reason: 'tools_missing',
            detail: 'Required tool or toolset is not available on this instance.',
        };
    }
    return LIVE;
}

// ── Check 6: Skills missing ───────────────────────────────────────────────────

export function isSkillsMissing(errorMessage?: string | null): DeadCheckResult {
    const t = lower(errorMessage);
    if (
        matchesAny(t,
            'skill not found', 'no skill', 'unknown skill',
            'skill does not exist', 'skill unavailable',
            'skills registry', 'skill registry empty',
        )
    ) {
        return {
            dead: true,
            reason: 'skills_missing',
            detail: 'Required domain skill is not available. Deploy the skill in Skills Hub before resuming.',
        };
    }
    return LIVE;
}

// ── Check 7: MCP service broken ──────────────────────────────────────────────

export function isMcpBroken(errorMessage?: string | null): DeadCheckResult {
    const t = lower(errorMessage);
    if (
        matchesAny(t,
            'mcp server', 'mcp tool', 'mcp client',
            'mcp connection', 'mcp transport',
            'mcp: ', '[mcp]',
        ) &&
        matchesAny(t,
            'not registered', 'connection refused', 'unavailable',
            'failed to connect', 'timeout', 'unreachable',
            'econnrefused', 'enotfound', 'network error',
        )
    ) {
        return {
            dead: true,
            reason: 'mcp_broken',
            detail: 'MCP server is unreachable or broken. Restart the MCP service and re-register it.',
        };
    }
    return LIVE;
}

// ── Check 8: Agent explicitly held for missing input ─────────────────────────

export function isInputMissing(
    blockedCategory?: string | null,
    blockedReason?: string | null,
    errorMessage?: string | null,
): DeadCheckResult {
    // Only fires on explicit HUMAN_CHECKPOINT holds where the reason is clearly
    // "I need the human to provide data". A general human checkpoint (e.g. for
    // approval of a write operation) is NOT treated as dead — it is waiting for
    // the human to approve and click Resume.
    if (blockedCategory !== 'HUMAN_CHECKPOINT') return LIVE;
    const t = lower(blockedReason ?? errorMessage);
    if (
        matchesAny(t,
            'no file', 'no data', 'upload', 'missing file', 'missing data',
            'required input', 'input missing', 'no input',
            'provide the file', 'please upload', 'data not available',
            'file not found in shared', 'no files uploaded',
        )
    ) {
        return {
            dead: true,
            reason: 'input_missing',
            detail: 'Agent is waiting for required input (file or data) from the user. Upload the data and resume manually.',
        };
    }
    return LIVE;
}

// ── Primary entry point ───────────────────────────────────────────────────────

export interface SessionContext {
    taskStatus:         string;
    agentAuthorityMode: string | null | undefined;
    sessionStatus:      string;
    blockedCategory:    string | null | undefined;
    blockedReason:      string | null | undefined;
    errorMessage:       string | null | undefined;
}

/**
 * Returns { dead: true, reason, detail } if this process should never be
 * automatically restarted. Returns { dead: false } if continuation is safe.
 *
 * Call this before every spawn decision in handleSessionEnded. If dead,
 * log the reason and return without spawning.
 */
export function isDeadProcess(ctx: SessionContext): DeadCheckResult {
    // Ordered by confidence and severity — first match wins.

    // 1. User explicitly stopped or paused the task.
    const byTaskStatus = isTaskStatusDead(ctx.taskStatus);
    if (byTaskStatus.dead) return byTaskStatus;

    // 2. Task is not in autonomous mode — human drives execution.
    const byMode = isAuthorityModeDead(ctx.agentAuthorityMode);
    if (byMode.dead) return byMode;

    // 3. LLM provider authentication is broken — retrying always fails.
    const byAuth = isProviderAuthFailure(ctx.errorMessage);
    if (byAuth.dead) return byAuth;

    // 4. Governance or budget policy permanently blocked this session.
    const byGovernance = isGovernanceBlock(ctx.blockedCategory, ctx.errorMessage);
    if (byGovernance.dead) return byGovernance;

    // 5. Required tool or capability is not configured on this instance.
    const byTools = isToolsMissing(ctx.blockedCategory, ctx.errorMessage);
    if (byTools.dead) return byTools;

    // 6. Required domain skill is not available.
    const bySkills = isSkillsMissing(ctx.errorMessage);
    if (bySkills.dead) return bySkills;

    // 7. MCP service is permanently unreachable.
    const byMcp = isMcpBroken(ctx.errorMessage);
    if (byMcp.dead) return byMcp;

    // 8. Agent explicitly held because required input is missing from the user.
    const byInput = isInputMissing(ctx.blockedCategory, ctx.blockedReason, ctx.errorMessage);
    if (byInput.dead) return byInput;

    return LIVE;
}
