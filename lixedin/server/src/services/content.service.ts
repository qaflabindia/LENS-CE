import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';

export class ContentService {
  async create(input: {
    authorId: string;
    type: string;
    body: string;
    title?: string;
    tags?: string[];
    mediaUrls?: string[];
    visibility?: string;
  }) {
    const author = await prisma.publicProfile.findUnique({ where: { id: input.authorId } });
    if (!author) throw new AppError(404, 'Author not found');

    return prisma.contentItem.create({
      data: {
        authorId: input.authorId,
        authorType: author.type,
        type: input.type as never,
        title: input.title,
        body: input.body,
        tags: input.tags ?? [],
        mediaUrls: input.mediaUrls ?? [],
        visibility: (input.visibility ?? 'PUBLIC') as never,
      },
    });
  }

  async changePost(authorId: string, id: string, body: string | null) {
    const result = await prisma.contentItem.updateMany({
      where: { id, authorId, deletedAt: null, type: 'POST' },
      data: body === null ? { deletedAt: new Date() } : { body },
    });
    if (!result.count) throw new AppError(404, 'Post not found');
  }

  async getFeed(handle: string, page = 1, limit = 20) {
    const profile = await prisma.publicProfile.findUnique({ where: { handle } });
    if (!profile?.isPublished || profile.isSuspended) throw new AppError(404, 'Profile not found');

    const take = Math.min(limit, 50);
    const skip = (page - 1) * take;

    const [items, total] = await Promise.all([
      prisma.contentItem.findMany({
        where: { authorId: profile.id, deletedAt: null, visibility: 'PUBLIC' },
        orderBy: { publishedAt: 'desc' },
        include: {
          author: { select: { handle: true, displayName: true, avatarUrl: true, type: true } },
        },
        take,
        skip,
      }),
      prisma.contentItem.count({
        where: { authorId: profile.id, deletedAt: null, visibility: 'PUBLIC' },
      }),
    ]);

    return { data: items, total, page, limit: take, hasMore: skip + take < total };
  }
}

export const contentService = new ContentService();
