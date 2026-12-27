import prisma from '../lib/prisma.js';
import type { PioNetworkContext } from '../types/index.js';

export class NetworkService {
  /**
   * Compute the network layer from viewerProfileId's perspective toward
   * subjectProfileId. Returns a fully-populated PioNetworkContext.
   *
   * 1st layer — direct CONNECT (accepted) between viewer and subject.
   * 2nd layer — mutual CONNECT contact, or both published by the same LENS tenant.
   * 3rd layer — open Exchange discovery (default).
   *
   * When viewerProfileId is null/undefined (unauthenticated), always 3rd layer.
   */
  async computeContext(
    viewerProfileId: string | null | undefined,
    subjectProfileId: string,
    subjectDid: string | null | undefined,
  ): Promise<PioNetworkContext> {
    if (!viewerProfileId || viewerProfileId === subjectProfileId) {
      return this.thirdLayer();
    }

    // ── 1st layer: direct connection ──────────────────────────────────────
    const direct = await prisma.relationship.findFirst({
      where: {
        OR: [
          { fromId: viewerProfileId, toId: subjectProfileId, type: 'CONNECT', status: 'ACTIVE' },
          { fromId: subjectProfileId, toId: viewerProfileId, type: 'CONNECT', status: 'ACTIVE' },
        ],
      },
      select: { id: true },
    });

    if (direct) {
      return {
        layer: 'FIRST',
        label: '1st Layer',
        reason: 'Direct connection',
        mutualCount: 0,
        tenantBridge: null,
        allowedActions: ['VIEW_PROFILE', 'VIEW_PROOF', 'MESSAGE', 'ENDORSE', 'RECOMMEND'],
      };
    }

    // ── 2nd layer: mutual connection ──────────────────────────────────────
    const viewerContacts = await prisma.relationship.findMany({
      where: { OR: [{ fromId: viewerProfileId }, { toId: viewerProfileId }], type: 'CONNECT', status: 'ACTIVE' },
      select: { fromId: true, toId: true },
    });
    const contactIds = viewerContacts.map(r => r.fromId === viewerProfileId ? r.toId : r.fromId);

    if (contactIds.length > 0) {
      const [mutualVia, mutualCount] = await Promise.all([
        prisma.relationship.findFirst({
          where: {
            OR: [
              { fromId: { in: contactIds }, toId: subjectProfileId, type: 'CONNECT', status: 'ACTIVE' },
              { fromId: subjectProfileId, toId: { in: contactIds }, type: 'CONNECT', status: 'ACTIVE' },
            ],
          },
          select: { fromId: true, toId: true },
        }),
        prisma.relationship.count({
          where: {
            OR: [
              { fromId: { in: contactIds }, toId: subjectProfileId, type: 'CONNECT', status: 'ACTIVE' },
              { fromId: subjectProfileId, toId: { in: contactIds }, type: 'CONNECT', status: 'ACTIVE' },
            ],
          },
        }),
      ]);

      if (mutualVia) {
        return {
          layer: 'SECOND',
          label: '2nd Layer',
          reason: `${mutualCount} mutual connection${mutualCount === 1 ? '' : 's'}`,
          mutualCount,
          tenantBridge: null,
          allowedActions: ['VIEW_PROFILE', 'VIEW_PROOF', 'FOLLOW', 'CONNECT', 'REQUEST_INTRO'],
        };
      }
    }

    // ── 2nd layer: shared LENS tenant ─────────────────────────────────────
    if (subjectDid) {
      const viewerProfile = await prisma.publicProfile.findUnique({
        where: { id: viewerProfileId },
        select: { did: true },
      });

      if (viewerProfile?.did) {
        const viewerTenants = await prisma.publicationEventLog.findMany({
          where: { subjectDid: viewerProfile.did, processingStatus: 'COMPLETED' },
          select: { sourceTenantDid: true },
          distinct: ['sourceTenantDid'],
        });
        const tenantDids = viewerTenants.map(t => t.sourceTenantDid);

        if (tenantDids.length > 0) {
          const sharedTenant = await prisma.publicationEventLog.findFirst({
            where: { subjectDid, sourceTenantDid: { in: tenantDids }, processingStatus: 'COMPLETED' },
            select: { sourceTenantDid: true },
          });

          if (sharedTenant) {
            return {
              layer: 'SECOND',
              label: '2nd Layer',
              reason: 'Same LENS tenant',
              mutualCount: 0,
              tenantBridge: sharedTenant.sourceTenantDid,
              allowedActions: ['VIEW_PROFILE', 'VIEW_PROOF', 'FOLLOW', 'CONNECT', 'REQUEST_INTRO'],
            };
          }
        }
      }
    }

    return this.thirdLayer();
  }

  async layerFilter(viewerId: string, layer: 'FIRST' | 'SECOND' | 'THIRD') {
    const edges = async (ids: string[]) => prisma.relationship.findMany({
      where: { type: 'CONNECT', status: 'ACTIVE', OR: [{ fromId: { in: ids } }, { toId: { in: ids } }] },
      select: { fromId: true, toId: true },
    });
    const direct = new Set((await edges([viewerId])).map(r => r.fromId === viewerId ? r.toId : r.fromId));
    if (layer === 'FIRST') return { in: [...direct] };

    const second = new Set<string>();
    if (direct.size) {
      for (const edge of await edges([...direct])) {
        second.add(direct.has(edge.fromId) ? edge.toId : edge.fromId);
      }
    }
    const viewer = await prisma.publicProfile.findUniqueOrThrow({ where: { id: viewerId }, select: { did: true } });
    if (viewer.did) {
      const tenants = await prisma.publicationEventLog.findMany({
        where: { subjectDid: viewer.did, processingStatus: 'COMPLETED' },
        distinct: ['sourceTenantDid'], select: { sourceTenantDid: true },
      });
      if (tenants.length) {
        const shared = await prisma.publicationEventLog.findMany({
          where: { sourceTenantDid: { in: tenants.map(t => t.sourceTenantDid) }, processingStatus: 'COMPLETED' },
          distinct: ['subjectDid'], select: { subjectDid: true },
        });
        const profiles = await prisma.publicProfile.findMany({
          where: { did: { in: shared.map(row => row.subjectDid) } }, select: { id: true },
        });
        for (const profile of profiles) second.add(profile.id);
      }
    }
    second.delete(viewerId);
    for (const id of direct) second.delete(id);
    return layer === 'SECOND' ? { in: [...second] } : { notIn: [viewerId, ...direct, ...second] };
  }

  private thirdLayer(): PioNetworkContext {
    return {
      layer: 'THIRD',
      label: '3rd Layer',
      reason: 'Open Exchange discovery',
      mutualCount: 0,
      tenantBridge: null,
      allowedActions: ['VIEW_PROFILE', 'VIEW_PROOF', 'FOLLOW', 'CONNECT'],
    };
  }
}

export const networkService = new NetworkService();
