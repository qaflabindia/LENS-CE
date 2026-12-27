import { Resend } from 'resend';

let _client: Resend | null = null;

function client(): Resend {
    if (!_client) _client = new Resend(process.env.RESEND_API_KEY);
    return _client;
}

const FROM    = process.env.RESEND_FROM_EMAIL ?? 'LENS <noreply@lens.app>';
const APP_URL = process.env.CLIENT_URL        ?? 'http://localhost:5173';

function verificationHtml(verifyUrl: string): string {
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>Verify your LENS email</title></head>
<body style="margin:0;padding:0;background:#030612;font-family:system-ui,sans-serif;color:#e2e8f0;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:48px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#0a0f1e;border:1px solid rgba(255,255,255,0.08);border-radius:24px;overflow:hidden;">
        <tr><td style="padding:40px 48px 32px;border-bottom:1px solid rgba(255,255,255,0.05);">
          <span style="font-size:22px;font-weight:900;letter-spacing:-0.04em;text-transform:uppercase;color:#fff;">
            LENS <span style="color:#3b82f6;">Platform.</span>
          </span>
        </td></tr>
        <tr><td style="padding:40px 48px;">
          <p style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.15em;color:#64748b;margin:0 0 16px;">Email Verification</p>
          <p style="font-size:16px;color:#cbd5e1;margin:0 0 12px;">Click the button below to verify your email address.</p>
          <p style="font-size:13px;color:#475569;margin:0 0 32px;">This link expires in <strong style="color:#e2e8f0;">7 days</strong>. If you did not create a LENS account, ignore this email.</p>
          <a href="${verifyUrl}" style="display:inline-block;background:#3b82f6;color:#000;font-size:12px;font-weight:900;text-transform:uppercase;letter-spacing:0.15em;text-decoration:none;padding:16px 32px;border-radius:12px;">
            Verify Email Address
          </a>
          <p style="font-size:11px;color:#334155;margin:32px 0 0;word-break:break-all;">
            Or copy: <a href="${verifyUrl}" style="color:#3b82f6;">${verifyUrl}</a>
          </p>
        </td></tr>
        <tr><td style="padding:24px 48px;background:rgba(255,255,255,0.02);border-top:1px solid rgba(255,255,255,0.05);">
          <p style="font-size:10px;color:#334155;margin:0;text-transform:uppercase;letter-spacing:0.1em;">
            LENS Productivity Platform &mdash; Automated message, do not reply.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

type LifecycleEmailOpts = {
    badge: string;
    heading: string;
    body: string;
    ctaLabel: string;
    ctaUrl: string;
    note?: string;
};

function lifecycleHtml(opts: LifecycleEmailOpts): string {
    return `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>${opts.heading}</title></head>
<body style="margin:0;padding:0;background:#030612;font-family:system-ui,sans-serif;color:#e2e8f0;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:48px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#0a0f1e;border:1px solid rgba(255,255,255,0.08);border-radius:24px;overflow:hidden;">
        <tr><td style="padding:40px 48px 32px;border-bottom:1px solid rgba(255,255,255,0.05);">
          <span style="font-size:22px;font-weight:900;letter-spacing:-0.04em;text-transform:uppercase;color:#fff;">
            LENS <span style="color:#3b82f6;">Platform.</span>
          </span>
        </td></tr>
        <tr><td style="padding:40px 48px;">
          <p style="font-size:11px;font-weight:700;text-transform:uppercase;letter-spacing:0.15em;color:#64748b;margin:0 0 12px;">${opts.badge}</p>
          <p style="font-size:20px;font-weight:900;letter-spacing:-0.02em;color:#f1f5f9;margin:0 0 16px;">${opts.heading}</p>
          <p style="font-size:14px;color:#cbd5e1;line-height:1.6;margin:0 0 32px;">${opts.body}</p>
          <a href="${opts.ctaUrl}" style="display:inline-block;background:#3b82f6;color:#000;font-size:11px;font-weight:900;text-transform:uppercase;letter-spacing:0.15em;text-decoration:none;padding:14px 28px;border-radius:10px;">
            ${opts.ctaLabel}
          </a>
          ${opts.note ? `<p style="font-size:11px;color:#334155;margin:28px 0 0;">${opts.note}</p>` : ''}
        </td></tr>
        <tr><td style="padding:24px 48px;background:rgba(255,255,255,0.02);border-top:1px solid rgba(255,255,255,0.05);">
          <p style="font-size:10px;color:#334155;margin:0;text-transform:uppercase;letter-spacing:0.1em;">
            LENS Productivity Platform &mdash; Automated message, do not reply.
          </p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export class EmailService {
    /** Dev fallback: sends the 6-digit OTP via Resend when MSG91 is not configured. */
    static async sendOtpEmail(email: string, otp: string): Promise<void> {
        const html = `<!DOCTYPE html>
<html>
<head><meta charset="utf-8"><title>LENS Verification Code</title></head>
<body style="margin:0;padding:0;background:#030612;font-family:system-ui,sans-serif;color:#e2e8f0;">
  <table width="100%" cellpadding="0" cellspacing="0" style="padding:48px 0;">
    <tr><td align="center">
      <table width="520" cellpadding="0" cellspacing="0" style="background:#0a0f1e;border:1px solid rgba(255,255,255,0.08);border-radius:24px;overflow:hidden;">
        <tr><td style="padding:40px 48px 32px;border-bottom:1px solid rgba(255,255,255,0.05);">
          <span style="font-size:22px;font-weight:900;letter-spacing:-0.04em;text-transform:uppercase;color:#fff;">LENS <span style="color:#3b82f6;">Platform.</span></span>
        </td></tr>
        <tr><td style="padding:40px 48px;">
          <p style="font-size:13px;font-weight:700;text-transform:uppercase;letter-spacing:0.15em;color:#64748b;margin:0 0 16px;">Email Verification</p>
          <p style="font-size:16px;color:#cbd5e1;margin:0 0 24px;">Enter the code below to verify your email address.</p>
          <div style="background:#0f1729;border:1px solid rgba(59,130,246,0.3);border-radius:16px;padding:28px;text-align:center;margin:0 0 28px;">
            <span style="font-size:40px;font-weight:900;letter-spacing:0.25em;color:#fff;font-family:monospace;">${otp}</span>
          </div>
          <p style="font-size:12px;color:#475569;margin:0;">This code expires in <strong style="color:#e2e8f0;">10 minutes</strong>. If you did not create a LENS account, ignore this email.</p>
        </td></tr>
        <tr><td style="padding:24px 48px;background:rgba(255,255,255,0.02);border-top:1px solid rgba(255,255,255,0.05);">
          <p style="font-size:10px;color:#334155;margin:0;text-transform:uppercase;letter-spacing:0.1em;">LENS Productivity Platform &mdash; Automated message, do not reply.</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

        if (!process.env.RESEND_API_KEY) {
            console.log(`[EMAIL:DEV] OTP for ${email}: ${otp}`);
            return;
        }

        const { error } = await client().emails.send({
            from:    FROM,
            to:      email,
            subject: `Your LENS verification code: ${otp}`,
            html,
        });

        if (error) {
            console.error(`[EMAIL] Failed to send OTP to ${email}:`, error);
            throw new Error(`Email delivery failed: ${error.message}`);
        }
    }

    static async sendVerificationEmail(email: string, token: string): Promise<void> {
        const verifyUrl = `${APP_URL}/verify-email?token=${token}`;

        if (!process.env.RESEND_API_KEY) {
            console.log(`[EMAIL:DEV] Verification link for ${email} → ${verifyUrl}`);
            return;
        }

        const { error } = await client().emails.send({
            from: FROM,
            to:   email,
            subject: 'Verify your LENS account email',
            html: verificationHtml(verifyUrl),
        });

        if (error) {
            console.error(`[EMAIL] Failed to send verification to ${email}:`, error);
            throw new Error(`Email delivery failed: ${error.message}`);
        }
    }

    private static async sendLifecycleEmail(email: string, subject: string, opts: LifecycleEmailOpts): Promise<void> {
        if (!process.env.RESEND_API_KEY) {
            console.log(`[EMAIL:DEV] ${subject} → ${email}`);
            return;
        }
        const { error } = await client().emails.send({
            from: FROM,
            to: email,
            subject,
            html: lifecycleHtml(opts),
        });
        if (error) {
            console.error(`[EMAIL] Failed to send "${subject}" to ${email}:`, error);
            throw new Error(`Email delivery failed: ${error.message}`);
        }
    }

    static async sendMissionAssignedEmail(
        email: string,
        taskTitle: string,
        taskId: string,
        recipientRole: 'doer' | 'reviewer',
        dueDate?: Date | null,
    ): Promise<void> {
        const taskUrl = `${APP_URL}/tasks/${taskId}`;
        const dueLine = dueDate
            ? `Due: <strong style="color:#f1f5f9;">${new Date(dueDate).toLocaleString()}</strong>`
            : 'No deadline set.';
        const isDoer = recipientRole === 'doer';
        await this.sendLifecycleEmail(email, `Mission assigned: ${taskTitle}`, {
            badge: isDoer ? 'New Assignment' : 'Mission Assigned — Review Pending',
            heading: taskTitle,
            body: isDoer
                ? `A mission has been assigned to you. Pick it up from your queue to begin execution.<br><br>${dueLine}`
                : `A mission has been assigned and is awaiting your review upon completion.<br><br>${dueLine}`,
            ctaLabel: isDoer ? 'Open Mission' : 'View Mission',
            ctaUrl: taskUrl,
        });
    }

    static async sendPickedUpEmail(
        email: string,
        taskTitle: string,
        taskId: string,
        pickedByLabel: string,
    ): Promise<void> {
        await this.sendLifecycleEmail(email, `Mission picked up: ${taskTitle}`, {
            badge: 'Mission In Progress',
            heading: taskTitle,
            body: `<strong style="color:#f1f5f9;">${pickedByLabel}</strong> has picked up this mission and execution is now underway.`,
            ctaLabel: 'Track Mission',
            ctaUrl: `${APP_URL}/tasks/${taskId}`,
        });
    }

    static async sendSubmittedForReviewEmail(
        email: string,
        taskTitle: string,
        taskId: string,
        submittedByLabel: string,
    ): Promise<void> {
        await this.sendLifecycleEmail(email, `Mission awaiting review: ${taskTitle}`, {
            badge: 'Review Required',
            heading: taskTitle,
            body: `<strong style="color:#f1f5f9;">${submittedByLabel}</strong> has submitted this mission for your review. Authorize or return for rework.`,
            ctaLabel: 'Review Mission',
            ctaUrl: `${APP_URL}/tasks/${taskId}`,
        });
    }

    static async sendReviewCompleteEmail(
        email: string,
        taskTitle: string,
        taskId: string,
        reviewerLabel: string,
    ): Promise<void> {
        await this.sendLifecycleEmail(email, `Mission approved: ${taskTitle}`, {
            badge: 'Mission Approved',
            heading: taskTitle,
            body: `Your submission for <strong style="color:#f1f5f9;">${taskTitle}</strong> has been reviewed and approved by ${reviewerLabel}.`,
            ctaLabel: 'View Mission',
            ctaUrl: `${APP_URL}/tasks/${taskId}`,
        });
    }

    static async sendReleasedToClientEmail(
        email: string,
        taskTitle: string,
        taskId: string,
    ): Promise<void> {
        await this.sendLifecycleEmail(email, `Mission completed: ${taskTitle}`, {
            badge: 'Mission Completed',
            heading: taskTitle,
            body: `Mission <strong style="color:#f1f5f9;">${taskTitle}</strong> has been completed. The captured results are now available for your review.`,
            ctaLabel: 'View Mission',
            ctaUrl: `${APP_URL}/tasks/${taskId}`,
        });
    }

    static async sendPasswordResetEmail(email: string, token: string): Promise<void> {
        const resetUrl = `${APP_URL}/reset-password?token=${token}`;

        if (!process.env.RESEND_API_KEY) {
            console.log(`[EMAIL:DEV] Password reset link for ${email} → ${resetUrl}`);
            return;
        }

        const html = lifecycleHtml({
            badge: 'Security Request',
            heading: 'Reset your password',
            body: `We received a request to reset the password for your LENS account.<br><br>Click the button below to choose a new password. This link expires in <strong style="color:#f1f5f9;">1 hour</strong>.`,
            ctaLabel: 'Reset Password',
            ctaUrl: resetUrl,
            note: `If you did not request a password reset, ignore this email — your password will not change.<br><br>Or copy the link: <a href="${resetUrl}" style="color:#3b82f6;word-break:break-all;">${resetUrl}</a>`,
        });

        const { error } = await client().emails.send({
            from:    FROM,
            to:      email,
            subject: 'Reset your LENS password',
            html,
        });

        if (error) {
            console.error(`[EMAIL] Failed to send password reset to ${email}:`, error);
            throw new Error(`Email delivery failed: ${error.message}`);
        }
    }
}
