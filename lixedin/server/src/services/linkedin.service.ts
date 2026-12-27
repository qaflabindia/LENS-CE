import crypto from 'node:crypto';
import type { LinkedInPost } from '@prisma/client';
import prisma from '../lib/prisma.js';
import { AppError } from '../middleware/errorHandler.js';
import {
  LinkedInUnconfirmedError,
  authorizeUrl,
  decryptToken,
  encryptToken,
  escapeCommentary,
  exchangeCode,
  fetchMember,
  linkedInSettings,
  linkedInWrite,
} from './linkedin-api.service.js';

const CONNECTION_ID = 'owner';
const STATE_TTL_MS = 10 * 60 * 1000;
const pendingStates = new Map<string, { expiry: number; connectionId: string }>();

/** Each exchange member links their own LinkedIn account; 'owner' is the operator's. */
export const memberConnectionId = (profileId: string) => `member:${profileId}`;

export interface PostInput {
  commentary: string;
  visibility?: 'PUBLIC' | 'CONNECTIONS';
  linkUrl?: string;
  linkTitle?: string;
  linkDescription?: string;
}

/** Accepts a URN or a linkedin.com post link. */
export function toTargetUrn(target: string): string {
  const decoded = decodeURIComponent(target.trim());
  const urn = decoded.match(/urn:li:(share|ugcPost|activity):\d+/);
  if (urn) return urn[0];
  const slug = decoded.match(/linkedin\.com\/posts\/\S*?-(share|ugcPost|activity)-(\d+)/);
  if (slug) return `urn:li:${slug[1]}:${slug[2]}`;
  throw new AppError(400, 'target must be a LinkedIn post URN or post link');
}

export async function session(connectionId: string = CONNECTION_ID) {
  const { tokenKey } = linkedInSettings();
  const connection = await prisma.linkedInConnection.findUnique({ where: { id: connectionId } });
  if (!connection) throw new AppError(409, 'LinkedIn is not connected');
  if (connection.expiresAt <= new Date()) throw new AppError(409, 'The LinkedIn sign-in has expired: connect again');
  return { token: decryptToken(connection.accessToken, tokenKey), personUrn: connection.personUrn };
}

export class LinkedInService {
  startConnection(connectionId: string = CONNECTION_ID): { url: string } {
    for (const [state, pending] of pendingStates) {
      if (pending.expiry < Date.now()) pendingStates.delete(state);
    }
    const state = crypto.randomBytes(24).toString('base64url');
    const url = authorizeUrl(state);
    pendingStates.set(state, { expiry: Date.now() + STATE_TTL_MS, connectionId });
    return { url };
  }

  async completeConnection(code: string, state: string): Promise<{ name: string }> {
    const pending = pendingStates.get(state);
    pendingStates.delete(state);
    if (!pending || pending.expiry < Date.now()) throw new AppError(400, 'This sign-in link has expired: start again');

    const token = await exchangeCode(code);
    const member = await fetchMember(token.accessToken);
    const data = {
      personUrn: member.personUrn,
      name: member.name,
      accessToken: encryptToken(token.accessToken, linkedInSettings().tokenKey),
      scopes: token.scope,
      expiresAt: new Date(Date.now() + token.expiresIn * 1000),
    };
    await prisma.linkedInConnection.upsert({
      where: { id: pending.connectionId },
      create: { id: pending.connectionId, ...data },
      update: data,
    });
    return { name: member.name };
  }

  async status(connectionId: string = CONNECTION_ID) {
    const connection = await prisma.linkedInConnection.findUnique({
      where: { id: connectionId },
      select: { name: true, personUrn: true, scopes: true, expiresAt: true },
    });
    if (!connection) return { connected: false as const };
    return { connected: connection.expiresAt > new Date(), ...connection };
  }

  async disconnect(connectionId: string = CONNECTION_ID) {
    await prisma.linkedInConnection.deleteMany({ where: { id: connectionId } });
    return { disconnected: true };
  }

  listPosts() {
    return prisma.linkedInPost.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  createDraft(input: PostInput) {
    assertLink(input);
    return prisma.linkedInPost.create({ data: input });
  }

  async publish(id: string): Promise<LinkedInPost> {
    const { token, personUrn } = await session();
    // Claim the draft first so two concurrent calls cannot post it twice.
    const claimed = await prisma.linkedInPost.updateMany({
      where: { id, status: { in: ['DRAFT', 'FAILED'] } },
      data: { status: 'PUBLISHING', failureReason: null },
    });
    const post = await this.findPost(id);
    if (claimed.count === 0) throw new AppError(409, `Post cannot be published while ${post.status}`);

    try {
      const { id: urn } = await linkedInWrite(token, 'POST', '/rest/posts', {
        author: personUrn,
        commentary: escapeCommentary(post.commentary),
        visibility: post.visibility,
        distribution: { feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: [] },
        lifecycleState: 'PUBLISHED',
        isReshareDisabledByAuthor: false,
        ...(post.linkUrl
          ? { content: { article: { source: post.linkUrl, title: post.linkTitle, description: post.linkDescription ?? undefined } } }
          : {}),
      });
      if (!urn) throw new LinkedInUnconfirmedError('no post id returned');
      return await prisma.linkedInPost.update({
        where: { id },
        data: { status: 'PUBLISHED', urn, publishedAt: new Date() },
      });
    } catch (err) {
      await prisma.linkedInPost.update({
        where: { id },
        data: {
          status: err instanceof LinkedInUnconfirmedError ? 'UNCONFIRMED' : 'FAILED',
          failureReason: err instanceof Error ? err.message : String(err),
        },
      });
      throw err;
    }
  }

  async editPost(id: string, input: Partial<PostInput>) {
    const post = await this.findPost(id);
    if (post.status === 'PUBLISHED') {
      const { commentary, ...rest } = input;
      if (!commentary || Object.values(rest).some(value => value !== undefined)) {
        throw new AppError(400, 'LinkedIn only allows the text of a published post to change');
      }
      const { token } = await session();
      await linkedInWrite(token, 'POST', `/rest/posts/${encodeURIComponent(post.urn!)}`,
        { patch: { $set: { commentary: escapeCommentary(commentary) } } }, 'PARTIAL_UPDATE');
      return prisma.linkedInPost.update({ where: { id }, data: { commentary } });
    }
    if (post.status !== 'DRAFT' && post.status !== 'FAILED') {
      throw new AppError(409, `Post cannot be edited while ${post.status}`);
    }
    assertLink({ ...post, ...input });
    return prisma.linkedInPost.update({ where: { id }, data: input });
  }

  async deletePost(id: string) {
    const post = await this.findPost(id);
    if (post.status === 'PUBLISHING') throw new AppError(409, 'Post is being published');
    if (post.status === 'PUBLISHED') {
      const { token } = await session();
      await linkedInWrite(token, 'DELETE', `/rest/posts/${encodeURIComponent(post.urn!)}`, undefined, 'DELETE');
      await prisma.linkedInPost.update({ where: { id }, data: { status: 'DELETED' } });
      return { deleted: true, removedFromLinkedIn: true };
    }
    await prisma.linkedInPost.delete({ where: { id } });
    return { deleted: true, removedFromLinkedIn: false };
  }

  listComments() {
    return prisma.linkedInComment.findMany({ orderBy: { createdAt: 'desc' }, take: 100 });
  }

  async createComment(input: { target: string; text: string; parentCommentUrn?: string }) {
    const targetUrn = toTargetUrn(input.target);
    const { token, personUrn } = await session();
    const { id, body } = await linkedInWrite(token, 'POST', `/rest/socialActions/${encodeURIComponent(targetUrn)}/comments`, {
      actor: personUrn,
      object: targetUrn,
      message: { text: input.text },
      ...(input.parentCommentUrn ? { parentComment: input.parentCommentUrn } : {}),
    });
    const commentId = id ?? (typeof body.id === 'string' ? body.id : null);
    if (!commentId) throw new LinkedInUnconfirmedError('no comment id returned');
    return prisma.linkedInComment.create({
      data: {
        targetUrn,
        commentId,
        commentUrn: typeof body.commentUrn === 'string' ? body.commentUrn : null,
        parentCommentUrn: input.parentCommentUrn,
        text: input.text,
      },
    });
  }

  async editComment(id: string, text: string) {
    const comment = await this.findComment(id);
    const { token, personUrn } = await session();
    await linkedInWrite(token, 'POST', `${commentPath(comment)}?actor=${encodeURIComponent(personUrn)}`,
      { patch: { message: { $set: { text } } } }, 'PARTIAL_UPDATE');
    return prisma.linkedInComment.update({ where: { id }, data: { text } });
  }

  async deleteComment(id: string) {
    const comment = await this.findComment(id);
    const { token, personUrn } = await session();
    await linkedInWrite(token, 'DELETE', `${commentPath(comment)}?actor=${encodeURIComponent(personUrn)}`);
    await prisma.linkedInComment.update({ where: { id }, data: { deletedAt: new Date() } });
    return { deleted: true };
  }

  private async findPost(id: string) {
    const post = await prisma.linkedInPost.findUnique({ where: { id } });
    if (!post) throw new AppError(404, 'Post not found');
    return post;
  }

  private async findComment(id: string) {
    const comment = await prisma.linkedInComment.findFirst({ where: { id, deletedAt: null } });
    if (!comment) throw new AppError(404, 'Comment not found');
    return comment;
  }
}

function commentPath(comment: { targetUrn: string; commentId: string }): string {
  return `/rest/socialActions/${encodeURIComponent(comment.targetUrn)}/comments/${encodeURIComponent(comment.commentId)}`;
}

function assertLink(input: { linkUrl?: string | null; linkTitle?: string | null }): void {
  if (input.linkUrl && !input.linkTitle) throw new AppError(400, 'linkTitle is required with linkUrl');
}

export const linkedInService = new LinkedInService();
