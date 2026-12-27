import type { Request, Response } from 'express';
import { z } from 'zod';
import { adminService } from '../services/admin.service.js';

export async function adminLogin(req: Request, res: Response): Promise<void> {
  const { email, password } = z.object({
    email: z.string().email(),
    password: z.string(),
  }).parse(req.body);
  const result = await adminService.login(email, password);
  res.json({ data: result });
}

export async function seedAdmin(req: Request, res: Response): Promise<void> {
  const body = z.object({
    email: z.string().email(),
    password: z.string().min(12),
    name: z.string().min(2),
    seedKey: z.string(),
  }).parse(req.body);

  if (body.seedKey !== process.env.ADMIN_SEED_KEY) {
    res.status(403).json({ error: 'Invalid seed key' });
    return;
  }
  const admin = await adminService.seedFirstAdmin(body);
  res.status(201).json({ data: { id: admin.id, email: admin.email, name: admin.name } });
}

export async function registerPublisher(req: Request, res: Response): Promise<void> {
  const body = z.object({
    tenantDid: z.string(),
    name: z.string().min(2),
    publicKeyPem: z.string(),
    trustedScopes: z.array(z.string()).optional(),
  }).parse(req.body);
  const publisher = await adminService.registerPublisher(body);
  res.status(201).json({ data: publisher });
}

export async function revokePublisher(req: Request, res: Response): Promise<void> {
  const result = await adminService.revokePublisher(String(req.params.id));
  res.json({ data: result });
}

export async function generateKeyPair(_req: Request, res: Response): Promise<void> {
  const { publicKey, privateKey } = adminService.generateKeyPair();
  res.json({ data: { publicKey, privateKey } });
}

export async function listPublications(req: Request, res: Response): Promise<void> {
  const page = parseInt((req.query.page as string) ?? '1', 10);
  const limit = parseInt((req.query.limit as string) ?? '20', 10);
  const result = await adminService.listPublications(page, limit);
  res.json(result);
}

export async function approvePublication(req: Request, res: Response): Promise<void> {
  const result = await adminService.approvePublication(String(req.params.id));
  res.json({ data: result });
}

export async function rejectPublication(req: Request, res: Response): Promise<void> {
  const { reason } = z.object({ reason: z.string().optional() }).parse(req.body);
  const result = await adminService.rejectPublication(String(req.params.id), reason);
  res.json({ data: result });
}

export async function listProfiles(req: Request, res: Response): Promise<void> {
  const page = parseInt((req.query.page as string) ?? '1', 10);
  const limit = parseInt((req.query.limit as string) ?? '20', 10);
  const filters = {
    type: req.query.type as string | undefined,
    isPublished: req.query.isPublished !== undefined ? req.query.isPublished === 'true' : undefined,
    isSuspended: req.query.isSuspended !== undefined ? req.query.isSuspended === 'true' : undefined,
    query: req.query.q as string | undefined,
  };
  const result = await adminService.listProfiles(page, limit, filters);
  res.json(result);
}

export async function suspendProfile(req: Request, res: Response): Promise<void> {
  const result = await adminService.suspendProfile(String(req.params.profileId), 'admin');
  res.json({ data: result });
}

export async function reinstateProfile(req: Request, res: Response): Promise<void> {
  const result = await adminService.reinstateProfile(String(req.params.profileId));
  res.json({ data: result });
}

export async function getStats(_req: Request, res: Response): Promise<void> {
  const stats = await adminService.getStats();
  res.json({ data: stats });
}
