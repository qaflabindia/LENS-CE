import type { Response } from 'express';
import { DisclosureAudience, ProfessionalClaimType } from '@prisma/client';
import { z } from 'zod';
import type { AuthenticatedRequest } from '../types/index.js';
import { profileService } from '../services/profile.service.js';
import { notificationService } from '../services/notification.service.js';
import { relationshipService } from '../services/relationship.service.js';
import { contentService } from '../services/content.service.js';
import { messageService } from '../services/message.service.js';
import { AppError } from '../middleware/errorHandler.js';
import { federationService } from '../services/federation.service.js';
import { audienceService, audienceSettingsSchema, linkedInImportSchema } from '../services/audience/audience.service.js';
import { lensPublicSyncService } from '../services/lens-public-sync.service.js';

const isoDate = z.string().datetime().transform(value => new Date(value));

export async function getMe(req: AuthenticatedRequest, res: Response): Promise<void> {
  const profile = await profileService.getOwnerProfile(req.actor!.id);
  res.json({ data: profile });
}

export async function updateProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    displayName: z.string().min(1).max(100).optional(),
    tagline: z.string().max(220).optional(),
    avatarUrl: z.string().url().optional(),
    bannerUrl: z.string().url().optional(),
    firstName: z.string().optional(),
    lastName: z.string().optional(),
    pronouns: z.string().optional(),
    headline: z.string().max(220).optional(),
    summary: z.string().max(2600).optional(),
    location: z.string().optional(),
    country: z.string().optional(),
    industry: z.string().optional(),
    openToWork: z.boolean().optional(),
    openToHire: z.boolean().optional(),
    openToServices: z.boolean().optional(),
    openToProjects: z.boolean().optional(),
    publicEmail: z.string().email().optional(),
    websiteUrl: z.string().url().optional(),
  }).parse(req.body);

  const { displayName, tagline, avatarUrl, bannerUrl, ...humanFields } = body;
  const updated = await profileService.updateProfile(req.actor!.id, {
    displayName, tagline, avatarUrl, bannerUrl,
  });

  if (Object.keys(humanFields).length > 0 && req.actor!.type === 'HUMAN') {
    await profileService.updateHumanProfile(req.actor!.id, humanFields);
  }
  lensPublicSyncService.notifyProfileUpdate(req.actor!, body);
  res.json({ data: updated });
}

export async function getSections(req: AuthenticatedRequest, res: Response): Promise<void> {
  const profile = await profileService.getOwnerProfile(req.actor!.id);
  res.json({ data: profile?.sections ?? [] });
}

export async function getClaims(req: AuthenticatedRequest, res: Response): Promise<void> {
  const claims = await federationService.listOwnerClaims(req.actor!.id);
  res.json({ data: claims });
}

export async function createClaim(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    type: z.nativeEnum(ProfessionalClaimType),
    title: z.string().min(1).max(180),
    summary: z.string().max(2600).optional(),
    value: z.record(z.unknown()),
    status: z.enum(['DRAFT', 'ASSERTED']).optional(),
    validFrom: isoDate.optional(),
    validUntil: isoDate.optional(),
    displayOrder: z.number().int().optional(),
    audience: z.nativeEnum(DisclosureAudience).optional(),
  }).parse(req.body);

  const claim = await federationService.createClaim(req.actor!.id, body);
  res.status(201).json({ data: claim });
}

export async function updateClaim(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    title: z.string().min(1).max(180).optional(),
    summary: z.string().max(2600).nullable().optional(),
    value: z.record(z.unknown()).optional(),
    status: z.enum(['DRAFT', 'ASSERTED', 'REVOKED']).optional(),
    validFrom: isoDate.nullable().optional(),
    validUntil: isoDate.nullable().optional(),
    displayOrder: z.number().int().optional(),
    audience: z.nativeEnum(DisclosureAudience).optional(),
  }).parse(req.body);

  const claim = await federationService.updateClaim(req.actor!.id, String(req.params.claimId), body);
  res.json({ data: claim });
}

export async function deleteClaim(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await federationService.deleteClaim(req.actor!.id, String(req.params.claimId));
  res.json({ data: result });
}

export async function syncLegacyClaims(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await federationService.syncProfileSections(req.actor!.id);
  res.json({ data: result });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export async function upsertSection(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    sectionType: z.string(),
    data: z.record(z.unknown()),
    displayOrder: z.number().int().optional(),
    visibility: z.enum(['PUBLIC', 'CONNECTIONS_ONLY', 'OWNER_ONLY']).optional(),
  }).parse(req.body);

  const section = await profileService.upsertSection(req.actor!.id, body.sectionType, body);
  lensPublicSyncService.notifySectionUpsert(req.actor!, section);
  res.status(201).json({ data: section });
}

export async function deleteSection(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await profileService.deleteSection(req.actor!.id, String(req.params.id));
  lensPublicSyncService.notifySectionDelete(req.actor!, result.sectionType);
  res.json({ data: result });
}

export async function getAnalytics(req: AuthenticatedRequest, res: Response): Promise<void> {
  const w = String(req.query.window ?? '30d');
  const window = (w === '7d' || w === '90d') ? w : '30d' as '7d' | '30d' | '90d';
  const snapshots = await profileService.getAnalytics(req.actor!.id, window);
  res.json({ data: snapshots });
}

export async function getNotifications(req: AuthenticatedRequest, res: Response): Promise<void> {
  const unreadOnly = req.query.unreadOnly === 'true';
  const page = parseInt((req.query.page as string) ?? '1', 10);
  const limit = parseInt((req.query.limit as string) ?? '20', 10);
  const result = await notificationService.list(req.actor!.id, unreadOnly, page, limit);
  res.json(result);
}

export async function markNotificationRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await notificationService.markRead(req.actor!.id, String(req.params.id));
  res.json({ data: result });
}

export async function markAllNotificationsRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await notificationService.markAllRead(req.actor!.id);
  res.json({ data: result });
}

export async function createAgentProfile(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    displayName: z.string().min(2).max(100),
    proposedHandle: z.string().min(3).max(32),
    roleTitle: z.string().min(2).max(100),
    rolePurpose: z.string().min(10).max(1000),
    agentClass: z.string(),
    autonomyLevel: z.enum(['SUPERVISED', 'SEMI_AUTONOMOUS', 'AUTONOMOUS']),
    riskClassification: z.enum(['LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
  }).parse(req.body);

  const profile = await profileService.createAgentProfile(req.accountId!, body);
  res.status(201).json({ data: profile });
}

export async function listOwnedResources(req: AuthenticatedRequest, res: Response): Promise<void> {
  const resources = await profileService.listOwnedResources(req.actor!.id);
  res.json({ data: resources });
}

export async function createOwnedResource(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    type: z.enum(['COMPANY', 'BRAND', 'PROJECT', 'PRODUCT', 'SERVICE', 'PROGRAM', 'SHOWCASE', 'NEWSLETTER', 'EVENT', 'JOB']),
    displayName: z.string().min(2).max(120),
    proposedHandle: z.string().min(3).max(32),
    tagline: z.string().max(220).optional(),
    description: z.string().max(2600).optional(),
    isPublished: z.boolean().optional(),
  }).parse(req.body);

  const resource = await profileService.createOwnedResource(req.actor!.id, body);
  res.status(201).json({ data: resource });
}

export async function updateOwnedResource(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    displayName: z.string().min(2).max(120).optional(),
    tagline: z.string().max(220).optional(),
    avatarUrl: z.string().url().optional(),
    bannerUrl: z.string().url().optional(),
    isPublished: z.boolean().optional(),
  }).parse(req.body);

  const resource = await profileService.updateOwnedResource(req.actor!.id, String(req.params.resourceId), body);
  res.json({ data: resource });
}

export async function upsertOwnedResourceSection(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    sectionType: z.enum(['ABOUT', 'SERVICES', 'FEATURED', 'ACTIVITY_SUMMARY', 'PROJECTS', 'RECOMMENDATIONS']),
    data: z.record(z.unknown()),
    displayOrder: z.number().int().optional(),
    visibility: z.enum(['PUBLIC', 'CONNECTIONS_ONLY', 'OWNER_ONLY']).optional(),
  }).parse(req.body);

  const section = await profileService.upsertOwnedResourceSection(req.actor!.id, String(req.params.resourceId), body.sectionType, body);
  res.status(201).json({ data: section });
}

export async function deleteOwnedResourceSection(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await profileService.deleteOwnedResourceSection(req.actor!.id, String(req.params.resourceId), String(req.params.sectionId));
  res.json({ data: result });
}

export async function addOwnedResourceRecommendation(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    recommenderHandle: z.string(),
    body: z.string().min(1).max(4000),
    relationshipContext: z.string().max(240).optional(),
    displayOrder: z.number().int().optional(),
  }).parse(req.body);

  const section = await profileService.addRecommendation(req.actor!.id, String(req.params.resourceId), body);
  res.status(201).json({ data: section });
}

export async function getRelationships(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { type, status } = req.query;
  const result = await relationshipService.listRelationships(
    req.actor!.id,
    type as string | undefined,
    status as string | undefined,
    req.query.direction === 'incoming',
  );
  res.json({ data: result });
}

export async function checkRelationship(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { handle } = z.object({ handle: z.string() }).parse(req.query);
  const result = await relationshipService.checkRelationship(req.actor!.id, handle);
  res.json({ data: result });
}

export async function follow(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { targetHandle } = z.object({ targetHandle: z.string() }).parse(req.body);
  if (!targetHandle) throw new AppError(400, 'targetHandle is required');
  const rel = await relationshipService.follow(req.actor!.id, targetHandle);
  res.status(201).json({ data: rel });
}

export async function subscribe(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { targetHandle } = z.object({ targetHandle: z.string() }).parse(req.body);
  if (!targetHandle) throw new AppError(400, 'targetHandle is required');
  const rel = await relationshipService.subscribe(req.actor!.id, targetHandle);
  res.status(201).json({ data: rel });
}

export async function connect(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    targetHandle: z.string(),
    note: z.string().max(300).optional(),
  }).parse(req.body);
  const rel = await relationshipService.connect(req.actor!.id, body.targetHandle, body.note);
  res.status(201).json({ data: rel });
}

export async function acceptConnection(req: AuthenticatedRequest, res: Response): Promise<void> {
  const rel = await relationshipService.acceptConnection(req.actor!.id, String(req.params.id));
  res.json({ data: rel });
}

export async function removeRelationship(req: AuthenticatedRequest, res: Response): Promise<void> {
  const result = await relationshipService.removeRelationship(req.actor!.id, String(req.params.id));
  res.json({ data: result });
}

export async function block(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { targetHandle } = z.object({ targetHandle: z.string() }).parse(req.body);
  if (!targetHandle) throw new AppError(400, 'targetHandle is required');
  const rel = await relationshipService.block(req.actor!.id, targetHandle);
  res.status(201).json({ data: rel });
}

export async function unblock(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { targetHandle } = z.object({ targetHandle: z.string() }).parse(req.body);
  if (!targetHandle) throw new AppError(400, 'targetHandle is required');
  const rel = await relationshipService.unblock(req.actor!.id, targetHandle);
  res.json({ data: rel });
}

export async function createContent(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    type: z.enum(['POST', 'ARTICLE', 'DOCUMENT', 'IMAGE_GALLERY', 'VIDEO', 'NEWSLETTER_ISSUE', 'SHARE', 'JOB_POST', 'EVENT_POST']),
    body: z.string().min(1).max(30000),
    title: z.string().max(200).optional(),
    tags: z.array(z.string()).max(10).optional(),
    mediaUrls: z.array(z.string().url()).max(10).optional(),
    visibility: z.enum(['PUBLIC', 'CONNECTIONS_ONLY', 'OWNER_ONLY']).optional(),
  }).parse(req.body);

  const item = await contentService.create({ ...body, authorId: req.actor!.id });
  res.status(201).json({ data: item });
}

export async function editPost(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { body } = z.object({ body: z.string().trim().min(1).max(30000) }).parse(req.body);
  await contentService.changePost(req.actor!.id, String(req.params.id), body);
  res.status(204).end();
}

export async function deletePost(req: AuthenticatedRequest, res: Response): Promise<void> {
  await contentService.changePost(req.actor!.id, String(req.params.id), null);
  res.status(204).end();
}

export async function listMessageThreads(req: AuthenticatedRequest, res: Response): Promise<void> {
  const threads = await messageService.listThreads(req.actor!.id);
  res.json({ data: threads });
}

export async function getMessageThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  const page = parseInt((req.query.page as string) ?? '1', 10);
  const limit = parseInt((req.query.limit as string) ?? '50', 10);
  const thread = await messageService.getThread(req.actor!.id, String(req.params.threadId), page, limit);
  res.json(thread);
}

export async function startMessageThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = z.object({
    targetHandle: z.string(),
    subject: z.string().max(200).optional(),
    body: z.string().min(1).max(10000),
  }).parse(req.body);
  const thread = await messageService.startThread(req.actor!.id, body);
  res.status(201).json({ data: thread });
}

export async function sendMessage(req: AuthenticatedRequest, res: Response): Promise<void> {
  const { body } = z.object({ body: z.string().min(1).max(10000) }).parse(req.body);
  const message = await messageService.sendMessage(req.actor!.id, String(req.params.threadId), body);
  res.status(201).json({ data: message });
}

export async function markMessageThreadRead(req: AuthenticatedRequest, res: Response): Promise<void> {
  const participant = await messageService.markRead(req.actor!.id, String(req.params.threadId));
  res.json({ data: participant });
}

export async function muteMessageThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  const participant = await messageService.setMuted(req.actor!.id, String(req.params.threadId), true);
  res.json({ data: participant });
}

export async function unmuteMessageThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  const participant = await messageService.setMuted(req.actor!.id, String(req.params.threadId), false);
  res.json({ data: participant });
}

export async function archiveMessageThread(req: AuthenticatedRequest, res: Response): Promise<void> {
  const participant = await messageService.archive(req.actor!.id, String(req.params.threadId));
  res.json({ data: participant });
}

export async function getAudience(req: AuthenticatedRequest, res: Response): Promise<void> {
  res.json({ data: await audienceService.overview(req.actor!.id) });
}

export async function importLinkedInResponses(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = linkedInImportSchema.parse(req.body);
  res.json({ data: await audienceService.importLinkedInResponses(req.actor!.id, body) });
}

export async function getAudienceSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
  res.json({ data: await audienceService.getSettings(req.actor!.id) });
}

export async function saveAudienceSettings(req: AuthenticatedRequest, res: Response): Promise<void> {
  const body = audienceSettingsSchema.parse(req.body);
  res.json({ data: await audienceService.saveSettings(req.actor!.id, body) });
}

export async function audiencePeople(req: AuthenticatedRequest, res: Response): Promise<void> {
  res.json({ data: await audienceService.peoplePage(req.actor!.id, req.body) });
}
export async function audienceEmployers(req: AuthenticatedRequest, res: Response): Promise<void> {
  const {revision,offset}=z.object({revision:z.string().length(64),offset:z.coerce.number().int().min(0).max(1000000)}).parse(req.query);
  res.json({ data: await audienceService.employers(req.actor!.id,revision,offset) });
}
export async function audienceBenchmarks(req: AuthenticatedRequest, res: Response): Promise<void> {
  res.json({ data: await audienceService.compare(req.actor!.id) });
}
