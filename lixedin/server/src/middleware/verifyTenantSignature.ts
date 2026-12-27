import type { Request, Response, NextFunction } from 'express';
import type { TrustedPublisher } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { verifyRS256, sha256Hex } from '../lib/signature.js';
import { AppError } from './errorHandler.js';
import type { LixedinPublicationPackage } from '../types/index.js';

// In-memory replay cache: nonce → expiresAt (ms)
// Production: replace with Redis SET with TTL
const replayCache = new Map<string, number>();
const REPLAY_WINDOW_MS = parseInt(process.env.INGEST_REPLAY_WINDOW_SECONDS ?? '300', 10) * 1000;

// Prune expired nonces every 10 minutes
setInterval(() => {
  const now = Date.now();
  for (const [nonce, exp] of replayCache) {
    if (exp < now) replayCache.delete(nonce);
  }
}, 600_000);

export async function verifyTenantSignature(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await verifySignedPayload(req, req.body as Partial<LixedinPublicationPackage>);
    next();
  } catch (err) {
    next(err);
  }
}

export async function verifyTenantStatusSignature(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    await verifySignedPayload(req, {
      packageId: String(req.params.packageId),
      sourceTenantDid: stringQuery(req.query.sourceTenantDid),
      issuedAt: stringQuery(req.query.issuedAt),
      nonce: stringQuery(req.query.nonce),
      signature: stringQuery(req.query.signature),
    });

    next();
  } catch (err) {
    next(err);
  }
}

async function verifySignedPayload(req: Request, payload: Partial<LixedinPublicationPackage>): Promise<void> {
  if (!payload.sourceTenantDid) throw new AppError(400, 'sourceTenantDid is required');
  if (!payload.nonce) throw new AppError(400, 'nonce is required');
  if (!payload.signature) throw new AppError(400, 'signature is required');
  if (!payload.packageId) throw new AppError(400, 'packageId is required');
  if (!payload.issuedAt) throw new AppError(400, 'issuedAt is required');

  const publisher = await prisma.trustedPublisher.findUnique({
    where: { tenantDid: payload.sourceTenantDid },
  });
  if (!publisher || publisher.status !== 'ACTIVE') {
    throw new AppError(403, 'Unknown or inactive publisher');
  }

  // Scope check: if trustedScopes is non-empty, the eventType must be in the allowlist
  const eventType = (payload as Record<string, unknown>).eventType as string | undefined;
  if (
    publisher.trustedScopes.length > 0 &&
    eventType &&
    !publisher.trustedScopes.includes(eventType)
  ) {
    throw new AppError(403, `Publisher is not authorised for event type: ${eventType}`);
  }

  assertFreshIssuedAt(payload.issuedAt);

  const { signature: _sig, ...payloadWithoutSig } = payload as Record<string, unknown>;
  const valid = verifyRS256(payloadWithoutSig, payload.signature, publisher.publicKeyPem);
  if (!valid) throw new AppError(403, 'Invalid package signature');

  const nonce = payload.nonce;
  if (replayCache.has(nonce)) throw new AppError(409, 'Duplicate nonce — replayed request');
  replayCache.set(nonce, Date.now() + REPLAY_WINDOW_MS);

  (req as Request & { rawPackageHash: string }).rawPackageHash = sha256Hex(JSON.stringify(payload));
  (req as Request & { publisher: TrustedPublisher }).publisher = publisher;
}

function assertFreshIssuedAt(issuedAt: string): void {
  const issuedAtMs = Date.parse(issuedAt);
  if (!Number.isFinite(issuedAtMs)) throw new AppError(400, 'issuedAt must be an ISO date');
  if (Math.abs(Date.now() - issuedAtMs) > REPLAY_WINDOW_MS) {
    throw new AppError(403, 'issuedAt is outside the replay window');
  }
}

function stringQuery(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}
