import type { Request } from 'express';

/**
 * Forensic provenance for a governance action — which channel and device performed
 * it. Threaded into `AuditLog.newValue` (and onward to the Hyperledger anchor) so a
 * phone-approved checkpoint is distinguishable from a web one in the audit trail.
 *
 * Channel defaults to `web`: an absent/blank `X-LENS-Channel` header means a request
 * that did not self-identify as mobile, which is the web client today.
 */
export interface GovernanceActionContext {
    channel: 'web' | 'mobile';
    deviceId?: string;
    deviceIntegrity?: string;
    userAgent?: string;
}

export function governanceContextFromRequest(req: Request): GovernanceActionContext {
    const raw = String(req.header('X-LENS-Channel') || '').toLowerCase();
    const channel: 'web' | 'mobile' = raw === 'mobile' || raw === 'ios' ? 'mobile' : 'web';
    const deviceId = req.header('X-LENS-Device-Id')?.trim() || undefined;
    const deviceIntegrity = req.header('X-LENS-Device-Integrity')?.trim() || undefined;
    const userAgent = req.header('user-agent')?.trim() || undefined;
    return { channel, deviceId, deviceIntegrity, userAgent };
}

/** Flatten an action context into the provenance keys stored on an audit entry. */
export function auditProvenance(ctx?: GovernanceActionContext): Record<string, string> {
    const out: Record<string, string> = { channel: ctx?.channel ?? 'web' };
    if (ctx?.deviceId) out.deviceId = ctx.deviceId;
    if (ctx?.deviceIntegrity) out.deviceIntegrity = ctx.deviceIntegrity;
    if (ctx?.userAgent) out.userAgent = ctx.userAgent;
    return out;
}
