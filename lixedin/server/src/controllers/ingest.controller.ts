import type { Request, Response } from 'express';
import { z } from 'zod';
import { publicationService } from '../services/publication.service.js';
import { sha256Hex } from '../lib/signature.js';
import type { TrustedPublisher } from '@prisma/client';
import { AppError } from '../middleware/errorHandler.js';
import prisma from '../lib/prisma.js';

type IngestRequest = Request & { rawPackageHash: string; publisher: TrustedPublisher };

export async function ingestHumanProfile(req: Request, res: Response): Promise<void> {
  const r = req as IngestRequest;
  const result = await publicationService.ingestHumanProfile(req.body, r.publisher, r.rawPackageHash);
  res.status(201).json({ data: result });
}

export async function ingestAgentProfile(req: Request, res: Response): Promise<void> {
  const r = req as IngestRequest;
  const result = await publicationService.ingestAgentProfile(req.body, r.publisher, r.rawPackageHash);
  res.status(201).json({ data: result });
}

export async function unpublishProfile(req: Request, res: Response): Promise<void> {
  const r = req as IngestRequest;
  const body = z.object({
    packageId: z.string(),
    subjectDid: z.string(),
    reason: z.enum(['OWNER_REQUEST', 'TENANT_UNPUBLISH', 'POLICY_VIOLATION']),
    sourceTenantDid: z.string(),
    issuedAt: z.string(),
    nonce: z.string(),
    signature: z.string(),
  }).parse(req.body);

  if (r.publisher.trustedScopes.length && !r.publisher.trustedScopes.includes('UNPUBLISH')) {
    throw new AppError(403, 'Publisher cannot unpublish profiles');
  }
  const result = await publicationService.unpublish(
    body.subjectDid,
    body.reason,
    body.sourceTenantDid,
    body.packageId,
    r.rawPackageHash ?? sha256Hex(JSON.stringify(req.body)),
    body.sourceTenantDid,
  );
  res.json({ data: result });
}

export async function getIngestStatus(req: Request, res: Response): Promise<void> {
  const packageId = String(req.params.packageId);
  const log = await prisma.publicationEventLog.findUnique({ where: { packageId } });
  if (!log || log.sourceTenantDid !== (req as IngestRequest).publisher.tenantDid) { res.status(404).json({ error: 'Package not found' }); return; }
  res.json({
    data: {
      packageId: log.packageId,
      status: log.processingStatus,
      handle: log.subjectHandle,
      processedAt: log.processedAt,
      failureReason: log.failureReason,
    },
  });
}
