import crypto from 'crypto';

/**
 * Verify an RS256 signature over a canonical (sorted-key) JSON object.
 * The signer must sign the same canonical form — use canonicalJson() on both sides.
 */
export function verifyRS256(
  payload: Record<string, unknown>,
  signatureBase64url: string,
  publicKeyPem: string,
): boolean {
  try {
    const canonical = canonicalJson(payload);
    const verify = crypto.createVerify('SHA256');
    verify.update(canonical, 'utf8');
    return verify.verify(publicKeyPem, signatureBase64url, 'base64url');
  } catch {
    return false;
  }
}

/**
 * Produce a canonical JSON string with sorted keys (deterministic across runtimes).
 * The `signature` field is excluded — it is over everything else.
 */
export function canonicalJson(obj: Record<string, unknown>): string {
  const sorted = sortKeys(obj);
  return JSON.stringify(sorted);
}

function sortKeys(val: unknown): unknown {
  if (val instanceof Date) return val.toISOString();
  if (Array.isArray(val)) return val.map(sortKeys);
  if (val !== null && typeof val === 'object') {
    const sorted: Record<string, unknown> = {};
    for (const k of Object.keys(val as Record<string, unknown>).sort()) {
      if (k === 'signature') continue; // exclude from signed payload
      sorted[k] = sortKeys((val as Record<string, unknown>)[k]);
    }
    return sorted;
  }
  return val;
}

/** SHA-256 hex digest of raw JSON string — used for rawPackageHash storage */
export function sha256Hex(input: string): string {
  return crypto.createHash('sha256').update(input, 'utf8').digest('hex');
}

/** Generate a secure random nonce (32 bytes hex) */
export function generateNonce(): string {
  return crypto.randomBytes(32).toString('hex');
}
