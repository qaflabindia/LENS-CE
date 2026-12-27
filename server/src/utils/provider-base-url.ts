import { AppError } from '../lib/app-error.js';
import { OLLAMA_PROVIDER_KEY } from '../agents/constants.js';

// Cloud metadata endpoints — no legitimate LLM provider base URL ever needs to
// reach these, regardless of provider. Blocked unconditionally.
const METADATA_HOSTS = new Set([
    '169.254.169.254', // AWS / GCP / Azure IMDS
    'fd00:ec2::254',    // AWS IMDSv2 (IPv6)
    '169.254.170.2',    // AWS ECS task metadata
]);

function isPrivateOrLoopbackHost(hostname: string): boolean {
    const host = hostname.toLowerCase();
    if (host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '0.0.0.0') return true;
    if (/^127\.\d+\.\d+\.\d+$/.test(host)) return true;
    if (/^10\.\d+\.\d+\.\d+$/.test(host)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host)) return true;
    if (/^192\.168\.\d+\.\d+$/.test(host)) return true;
    if (host.startsWith('fc') || host.startsWith('fd')) return true; // IPv6 unique local
    if (host === '::' || host.startsWith('fe80:')) return true; // IPv6 unspecified / link-local
    return false;
}

/**
 * Validates an operator-supplied LLM provider base URL before it's persisted.
 * Only the 'ollama' provider is expected to run on the LENS server's own
 * network (self-hosted local inference) — every other provider must resolve
 * to a public https endpoint. This prevents a compromised/malicious Admin
 * from redirecting outbound LLM traffic (which carries the tenant's real
 * provider secret) at an internal host or the cloud metadata endpoint.
 */
export function assertSafeProviderBaseUrl(providerKey: string, rawBaseUrl: string | undefined | null): void {
    const value = String(rawBaseUrl || '').trim();
    if (!value) return;

    let parsed: URL;
    try {
        parsed = new URL(value);
    } catch {
        throw new AppError(`Invalid provider base URL: "${value}"`, 400);
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new AppError(`Provider base URL must be http or https, got: ${parsed.protocol}`, 400);
    }

    if (METADATA_HOSTS.has(parsed.hostname.toLowerCase())) {
        throw new AppError('Provider base URL may not target a cloud metadata endpoint', 400);
    }

    const allowsPrivateNetwork = providerKey === OLLAMA_PROVIDER_KEY;
    if (!allowsPrivateNetwork) {
        if (parsed.protocol !== 'https:') {
            throw new AppError(`Provider base URL for "${providerKey}" must use https`, 400);
        }
        if (isPrivateOrLoopbackHost(parsed.hostname)) {
            throw new AppError(
                `Provider base URL for "${providerKey}" may not target a private or loopback address`,
                400,
            );
        }
    }
}
