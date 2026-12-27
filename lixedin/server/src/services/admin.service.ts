import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import prisma from '../lib/prisma.js';
import { signAdminToken } from '../lib/jwt.js';
import { config } from '../lib/config.js';
import { AppError } from '../middleware/errorHandler.js';

export class AdminService {
  async login(email: string, password: string) {
    const admin = await prisma.adminUser.findUnique({ where: { email } });
    if (!admin || !admin.isActive) throw new AppError(401, 'Invalid credentials');

    const valid = await bcrypt.compare(password, admin.passwordHash);
    if (!valid) throw new AppError(401, 'Invalid credentials');

    await prisma.adminUser.update({ where: { id: admin.id }, data: { lastLoginAt: new Date() } });

    const token = signAdminToken({ adminId: admin.id, email: admin.email, role: admin.role });
    return { token, admin: { id: admin.id, email: admin.email, name: admin.name, role: admin.role } };
  }

  async registerPublisher(input: {
    tenantDid: string;
    name: string;
    publicKeyPem: string;
    trustedScopes?: string[];
  }) {
    const existing = await prisma.trustedPublisher.findUnique({
      where: { tenantDid: input.tenantDid },
    });
    if (existing) throw new AppError(409, 'Publisher already registered');

    return prisma.trustedPublisher.create({
      data: {
        tenantDid: input.tenantDid,
        name: input.name,
        publicKeyPem: input.publicKeyPem,
        trustedScopes: input.trustedScopes ?? [],
      },
    });
  }

  async revokePublisher(tenantDid: string) {
    const publisher = await prisma.trustedPublisher.findUnique({ where: { tenantDid } });
    if (!publisher) throw new AppError(404, 'Publisher not found');
    return prisma.trustedPublisher.update({
      where: { tenantDid },
      data: { status: 'REVOKED' },
    });
  }

  async approvePublication(id: string) {
    const pub = await prisma.publicationEventLog.findUnique({ where: { id } });
    if (!pub) throw new AppError(404, 'Publication not found');
    if (pub.processingStatus === 'COMPLETED') throw new AppError(409, 'Publication already approved');
    return prisma.publicationEventLog.update({
      where: { id },
      data: { processingStatus: 'COMPLETED', processedAt: new Date() },
    });
  }

  async rejectPublication(id: string, reason?: string) {
    const pub = await prisma.publicationEventLog.findUnique({ where: { id } });
    if (!pub) throw new AppError(404, 'Publication not found');
    if (pub.processingStatus === 'REJECTED') throw new AppError(409, 'Publication already rejected');
    return prisma.publicationEventLog.update({
      where: { id },
      data: {
        processingStatus: 'REJECTED',
        processedAt: new Date(),
        failureReason: reason ?? 'Rejected by admin',
      },
    });
  }

  async listProfiles(page = 1, limit = 20, filters: {
    type?: string;
    isPublished?: boolean;
    isSuspended?: boolean;
    query?: string;
  } = {}) {
    const take = Math.min(limit, 100);
    const skip = (page - 1) * take;
    const where = {
      ...(filters.type ? { type: filters.type as any } : {}),
      ...(filters.isPublished !== undefined ? { isPublished: filters.isPublished } : {}),
      ...(filters.isSuspended !== undefined ? { isSuspended: filters.isSuspended } : {}),
      ...(filters.query?.trim()
        ? {
            OR: [
              { displayName: { contains: filters.query, mode: 'insensitive' as const } },
              { handle: { contains: filters.query, mode: 'insensitive' as const } },
            ],
          }
        : {}),
    };
    const [items, total] = await Promise.all([
      prisma.publicProfile.findMany({
        where,
        orderBy: { updatedAt: 'desc' },
        take,
        skip,
        include: {
          humanProfile: { select: { firstName: true, lastName: true, headline: true } },
          personaProfile: { select: { roleTitle: true, agentClass: true } },
          trustBadges: { where: { revokedAt: null }, select: { badgeType: true } },
        },
      }),
      prisma.publicProfile.count({ where }),
    ]);
    return { data: items, total, page, limit: take, hasMore: skip + take < total };
  }

  async listPublications(page = 1, limit = 20) {
    const take = Math.min(limit, 100);
    const skip = (page - 1) * take;
    const [items, total] = await Promise.all([
      prisma.publicationEventLog.findMany({
        orderBy: { receivedAt: 'desc' },
        take,
        skip,
        include: { publisher: { select: { name: true, tenantDid: true } } },
      }),
      prisma.publicationEventLog.count(),
    ]);
    return { data: items, total, page, limit: take, hasMore: skip + take < total };
  }

  async suspendProfile(profileId: string, adminId: string) {
    const profile = await prisma.publicProfile.findUnique({ where: { id: profileId } });
    if (!profile) throw new AppError(404, 'Profile not found');

    await prisma.$transaction([
      prisma.publicProfile.update({
        where: { id: profileId },
        data: { isSuspended: true, isPublished: false },
      }),
      prisma.profileTombstone.upsert({
        where: { profileId },
        create: {
          profileId,
          handle: profile.handle,
          did: profile.did,
          reason: 'ADMIN_SUSPENSION',
          requestedBy: adminId,
        },
        update: { reason: 'ADMIN_SUSPENSION', requestedBy: adminId, tombstonedAt: new Date() },
      }),
    ]);
    return { suspended: true };
  }

  async reinstateProfile(profileId: string) {
    await prisma.$transaction([
      prisma.publicProfile.update({
        where: { id: profileId },
        data: { isSuspended: false },
      }),
      prisma.profileTombstone.deleteMany({ where: { profileId } }),
    ]);
    return { reinstated: true };
  }

  async getStats() {
    const [totalProfiles, totalHumans, totalPersonas, totalPublished, totalPublications] =
      await Promise.all([
        prisma.publicProfile.count(),
        prisma.publicProfile.count({ where: { type: 'HUMAN' } }),
        prisma.publicProfile.count({ where: { type: 'PERSONA' } }),
        prisma.publicProfile.count({ where: { isPublished: true } }),
        prisma.publicationEventLog.count({ where: { processingStatus: 'COMPLETED' } }),
      ]);
    return { totalProfiles, totalHumans, totalPersonas, totalPublished, totalPublications };
  }

  /** One-time admin seed — only usable when no admin exists */
  async seedFirstAdmin(input: { email: string; password: string; name: string }) {
    const count = await prisma.adminUser.count();
    if (count > 0) throw new AppError(403, 'Admin already exists');

    const passwordHash = await bcrypt.hash(input.password, config.bcryptRounds);
    return prisma.adminUser.create({
      data: { email: input.email, passwordHash, name: input.name, role: 'SUPER_ADMIN' },
    });
  }

  /** Generate an RSA-2048 key pair for a tenant — convenience tool for LENS onboarding */
  generateKeyPair() {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', {
      modulusLength: 2048,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
    });
    return { publicKey, privateKey };
  }
}

export const adminService = new AdminService();
