import crypto from 'node:crypto';
import type { ProfileSection, PublicProfile } from '@prisma/client';

type PublicExchangeSyncEventType = 'PROFILE_UPDATE' | 'SECTION_UPSERT' | 'SECTION_DELETE';

interface PublicExchangeProfilePatch {
  displayName?: string;
  tagline?: string | null;
  headline?: string | null;
  summary?: string | null;
  location?: string | null;
  websiteUrl?: string | null;
  openToWork?: boolean;
  openToHire?: boolean;
  openToServices?: boolean;
  openToProjects?: boolean;
}

interface PublicExchangeSectionPatch {
  sectionType: string;
  displayOrder?: number;
  data?: Record<string, unknown>;
}

interface PublicExchangeProfileSyncPayload {
  eventId: string;
  eventType: PublicExchangeSyncEventType;
  source: 'LIXEDIN_PUBLIC_EXCHANGE';
  subjectDid: string;
  exchangeHandle: string;
  actorProfileId: string;
  issuedAt: string;
  profile?: PublicExchangeProfilePatch;
  section?: PublicExchangeSectionPatch;
}

const endpoint = process.env.LENS_PUBLIC_EXCHANGE_SYNC_URL;
const secret = process.env.LIXEDIN_SYNC_SECRET ?? process.env.LIXEDIN_SSO_SECRET;

export class LensPublicSyncService {
  notifyProfileUpdate(actor: PublicProfile, profile: PublicExchangeProfilePatch): void {
    this.notify(actor, {
      eventType: 'PROFILE_UPDATE',
      profile,
    });
  }

  notifySectionUpsert(actor: PublicProfile, section: ProfileSection): void {
    this.notify(actor, {
      eventType: 'SECTION_UPSERT',
      section: {
        sectionType: section.sectionType,
        displayOrder: section.displayOrder,
        data: isRecord(section.data) ? section.data : {},
      },
    });
  }

  notifySectionDelete(actor: PublicProfile, sectionType: string): void {
    this.notify(actor, {
      eventType: 'SECTION_DELETE',
      section: { sectionType },
    });
  }

  private notify(
    actor: PublicProfile,
    event: Pick<PublicExchangeProfileSyncPayload, 'eventType' | 'profile' | 'section'>,
  ): void {
    if (!endpoint || !secret || actor.type !== 'HUMAN' || !actor.did) return;
    const payload: PublicExchangeProfileSyncPayload = {
      eventId: crypto.randomUUID(),
      eventType: event.eventType,
      source: 'LIXEDIN_PUBLIC_EXCHANGE',
      subjectDid: actor.did,
      exchangeHandle: actor.handle,
      actorProfileId: actor.id,
      issuedAt: new Date().toISOString(),
      profile: event.profile,
      section: event.section,
    };
    void this.deliver(payload).catch((err: unknown) => {
      const message = err instanceof Error ? err.message : String(err);
      console.warn(`[LensPublicSync] failed to deliver ${payload.eventType} for ${actor.handle}: ${message}`);
    });
  }

  private async deliver(payload: PublicExchangeProfileSyncPayload): Promise<void> {
    const issuedAt = payload.issuedAt;
    const body = JSON.stringify(payload);
    const signature = crypto.createHmac('sha256', secret!).update(`${issuedAt}.${body}`).digest('hex');
    const response = await fetch(endpoint!, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-lixedin-sync-timestamp': issuedAt,
        'x-lixedin-sync-signature': `sha256=${signature}`,
      },
      body,
    });
    if (!response.ok) {
      throw new Error(`LENS sync receiver responded ${response.status}`);
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const lensPublicSyncService = new LensPublicSyncService();
