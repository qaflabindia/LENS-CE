const SMS_OTP_URL = 'https://api.msg91.com/api/v5/otp';
const EMAIL_URL   = 'https://api.msg91.com/api/v5/email/send';
const OTP_TTL_MIN = 10;

function normalizePhone(phone: string): string {
    return phone.replace(/[\s\-().]/g, '');
}


export class Msg91Service {
    /**
     * Sends a 6-digit OTP via MSG91 SMS.
     * Dev/no-key: logs to console.
     */
    static async sendSmsOtp(phone: string, otp: string): Promise<void> {
        const apiKey     = process.env.MSG91_API_KEY;
        const templateId = process.env.MSG91_TEMPLATE_ID;

        if (!apiKey) {
            console.log(`[MSG91:DEV] SMS OTP for ${phone}: ${otp}  (expires in ${OTP_TTL_MIN} min)`);
            return;
        }

        const res = await fetch(SMS_OTP_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', authkey: apiKey },
            body: JSON.stringify({
                mobile: normalizePhone(phone),
                otp,
                otp_expiry: OTP_TTL_MIN,
                ...(templateId ? { template_id: templateId } : {}),
            }),
        });

        if (!res.ok) {
            const body = await res.text().catch(() => '');
            throw new Error(`MSG91 SMS error ${res.status}: ${body}`);
        }
    }

    /**
     * Sends a 6-digit OTP via MSG91 Email.
     * Uses template_id when MSG91_EMAIL_TEMPLATE_ID is set; otherwise sends inline HTML.
     * Dev/no-key: logs to console.
     */
    static async sendEmailOtp(email: string, otp: string): Promise<void> {
        const apiKey     = process.env.MSG91_API_KEY;
        const fromEmail  = process.env.MSG91_EMAIL_FROM ?? 'noreply@lens.app';
        const templateId = process.env.MSG91_EMAIL_TEMPLATE_ID;

        if (!apiKey) {
            console.log(`[MSG91:DEV] Email OTP for ${email}: ${otp}  (expires in ${OTP_TTL_MIN} min)`);
            return;
        }

        const domain    = fromEmail.split('@')[1] ?? '';
        const resolvedTemplate = templateId ?? 'global_otp';

        const payload = {
            to:          [{ email, name: email }],
            from:        { email: fromEmail, name: 'LENS Platform' },
            domain,
            template_id: resolvedTemplate,
            variables:   { otp, app_name: 'LENS' },
        };

        const res = await fetch(EMAIL_URL, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', authkey: apiKey },
            body: JSON.stringify(payload),
        });

        if (!res.ok) {
            const body = await res.text().catch(() => '');
            throw new Error(`MSG91 Email error ${res.status}: ${body}`);
        }
    }
}
