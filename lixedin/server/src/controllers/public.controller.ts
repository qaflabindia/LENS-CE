import { z } from 'zod';
import type { Request, Response } from 'express';
import { publicSectionData } from '../services/public-section.js';
import { profileService } from '../services/profile.service.js';
import { searchService } from '../services/search.service.js';
import { contentService } from '../services/content.service.js';
import { pioDocumentService } from '../services/pio-document.service.js';
import { federationService } from '../services/federation.service.js';
import type { ProfileType, TrustBadgeType } from '@prisma/client';
import type { AuthenticatedRequest } from '../types/index.js';

function viewerId(req: Request): string | null {
  return (req as AuthenticatedRequest).actor?.id ?? null;
}

export async function search(req: Request, res: Response): Promise<void> {
  const { q, type, trust_tier, page, limit } = req.query;
  const vid = viewerId(req);
  const layer = z.enum(['FIRST', 'SECOND', 'THIRD']).optional().parse(req.query.layer);
  if (layer && !vid) {
    res.status(401).json({ error: 'Sign in to filter your network' });
    return;
  }
  const result = await searchService.search({
    network: layer && vid ? { layer, viewerId: vid } : undefined,
    query: q as string | undefined,
    type: type as ProfileType | undefined,
    trustTier: trust_tier as TrustBadgeType | undefined,
    page: page ? parseInt(page as string, 10) : 1,
    limit: limit ? parseInt(limit as string, 10) : 20,
  });

  const mappedData = await Promise.all(
    result.data.map((p) => pioDocumentService.getByHandle(p.handle, vid))
  );

  res.json({
    ...result,
    data: mappedData,
  });
}

export async function getProfile(req: Request, res: Response): Promise<void> {
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getProfileClaims(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  const claims = await federationService.listPublicClaims(profile.id);
  res.json({ data: claims.map(claim => ({ ...claim, value: publicSectionData(claim.value) })) });
}

export async function getHumanProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'HUMAN') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getAgentProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'PERSONA') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getCompanyProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'COMPANY') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getProjectProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'PROJECT') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getNewsletterProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'NEWSLETTER') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getJobProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'JOB') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getEventProfile(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  if (profile.type !== 'EVENT') { res.status(404).json({ error: 'Profile not found' }); return; }
  const doc = await pioDocumentService.getByHandle(String(req.params.handle), viewerId(req));
  res.json({ data: doc });
}

export async function getProof(req: Request, res: Response): Promise<void> {
  const anchor = await profileService.getProofByHash(String(req.params.dltHash));
  res.json({ data: anchor });
}

export async function getTrustBadge(req: Request, res: Response): Promise<void> {
  const profile = await profileService.getByHandle(String(req.params.handle));
  const activeBadges = profile.trustBadges.filter(badge => !badge.revokedAt);
  const trustTier = activeBadges[0]?.badgeType ?? 'SELF_DECLARED';
  res.json({
    data: {
      handle: profile.handle,
      did: profile.did,
      trustTier,
      badges: activeBadges,
      anchors: profile.verificationAnchors,
    },
  });
}

export async function getProfileFeed(req: Request, res: Response): Promise<void> {
  const { page, limit } = req.query;
  const result = await contentService.getFeed(
    String(req.params.handle),
    page ? parseInt(String(page), 10) : 1,
    limit ? parseInt(String(limit), 10) : 20,
  );
  res.json(result);
}
