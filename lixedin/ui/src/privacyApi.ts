import { api } from './api';

/** Everything a member has put in public view, in the order the dashboard lists it. */
export const ACTIVITY_KINDS = ['POST', 'REPOST', 'ARTICLE', 'MEDIA', 'VOTE', 'COMMENT', 'REACTION'] as const;

export type ArchiveKind = 'PROFILE' | 'POSITION' | 'EDUCATION' | 'SKILL' | 'POST' | 'REPOST' | 'ARTICLE' | 'MEDIA' | 'VOTE' | 'COMMENT' | 'REACTION';
export type ArchiveStatus = 'ACTIVE' | 'FAILED' | 'DELETED' | 'ERASED';

export interface ArchiveItem {
  id: string;
  kind: ArchiveKind;
  status: ArchiveStatus;
  erasedVia: string | null;
  url: string | null;
  postUrl?: string | null;
  text: string | null;
  data: Record<string, string> | null;
  occurredAt: string | null;
  failureReason: string | null;
  erasedAt: string | null;
  canEdit: boolean;
  canDeleteOnLinkedIn: boolean;
  sphere: 'PROFESSIONAL' | 'OUTSIDE_PROFESSIONAL' | null;
  relevance: 'RELEVANT' | 'NOT_RELEVANT' | null;
  themes: string[];
  harmScore: number | null;
  harmReason: string | null;
  assessedBy: 'RULES' | 'LLM' | null;
}

export interface PrivacySummary {
  kinds: Record<string, Partial<Record<ArchiveStatus, number>>>;
  lastImport: { fileName: string; createdAt: string } | null;
  linkedIn: { connected: boolean; name?: string; expiresAt?: string };
}

export interface ImportResult {
  importId: string;
  added: Record<string, number>;
  gone: Record<string, number>;
  stillThere: Record<string, number>;
  alreadyKnown: number;
  skippedErased: number;
  files: string[];
  warnings: string[];
}

export interface SyncPreview {
  sections: Record<string, { add: Record<string, unknown>[]; alreadyPresent: number }>;
  text: Record<string, { current: string; incoming: string; action: 'none' | 'fill' | 'same' | 'differs' }>;
}

const base = '/api/me/linkedin';

export const getPrivacySummary = () => api.get(`${base}/summary`).then(r => r.data.data as PrivacySummary);

export const uploadArchive = (file: File) =>
  api.post(`${base}/archive`, file, { headers: { 'Content-Type': 'application/zip', 'X-File-Name': file.name } })
    .then(r => r.data.data as ImportResult);

export interface KindCompare {
  loaded: number;
  linkedin: number | null;
  lixedin: number;
  forgottenHere: number;
  removedViaLinkedIn: number;
  removedByHand: number;
  missing: number;
  stillThere: number;
  snapshot: { fileName: string; at: string } | null;
}

export interface Compare {
  kinds: Record<string, KindCompare>;
  original: { fileName: string; at: string } | null;
  inSync: boolean;
  differences: number;
  recent: { type: string; kind: string; createdAt: string }[];
}

export const getCompare = () => api.get(`${base}/compare`).then(r => r.data.data as Compare);
export const reconcileMissing = () => api.post(`${base}/compare/reconcile`).then(r => r.data.data as { deleted: number });

export interface ItemQuery {
  kind?: ArchiveKind;
  status?: ArchiveStatus;
  search?: string;
  from?: string;
  to?: string;
  visibility?: string;
  reactionType?: string;
  hasLink?: string;
  hasMedia?: string;
  onPost?: string;
  autoDeletable?: string;
  erasedVia?: string;
  sphere?: string;
  relevance?: string;
  theme?: string;
  minHarm?: number;
  maxHarm?: number;
  assessed?: string;
  by?: 'date' | 'harm';
}

export interface Tally { value: string; count: number }
export interface ThemeTally extends Tally { label: string }
export interface Facets {
  total: number;
  years: Tally[];
  visibility: Tally[];
  reactionTypes: Tally[];
  withLink: number;
  withMedia: number;
  posts: Tally[];
  autoDeletable: number;
  erasedVia: Tally[];
  undated: number;
  themes: ThemeTally[];
  unclassified: number;
  assessment: { assessed: number; high: number; medium: number; low: number; outsideProfessional: number; notRelevant: number };
}

export const getFacets = (kind: 'POST' | 'REPOST' | 'ARTICLE' | 'MEDIA' | 'VOTE' | 'COMMENT' | 'REACTION', status?: ArchiveStatus | '') =>
  api.get(`${base}/items/facets`, { params: { kind, ...(status ? { status } : {}) } }).then(r => r.data.data as Facets);

const clean = (q: ItemQuery) => Object.fromEntries(Object.entries(q).filter(([, v]) => v !== '' && v !== undefined && v !== null));

export const listArchiveItems = (q: ItemQuery & { page: number; sort: 'asc' | 'desc' }) =>
  api.get(`${base}/items`, { params: { ...clean(q), limit: 25 } })
    .then(r => r.data.data as { items: ArchiveItem[]; total: number; page: number; limit: number });

export const selectableIds = (q: ItemQuery) =>
  api.get(`${base}/items/ids`, { params: clean(q) }).then(r => r.data.data as { ids: string[]; truncated: boolean });

export const previewSync = () => api.get(`${base}/sync/preview`).then(r => r.data.data as SyncPreview);
export const applySync = (overwrite: string[]) =>
  api.post(`${base}/sync/apply`, { overwrite }).then(r => r.data.data as { addedEntries: number; updatedFields: string[] });

export const eraseItems = (ids: string[], mode: 'LOCAL' | 'LINKEDIN') =>
  api.post(`${base}/erase`, { ids, mode })
    .then(r => r.data.data as { results: { id: string; outcome: 'ERASED' | 'DELETED' | 'FAILED'; note?: string }[] });

export const editArchiveItem = (id: string, text: string) =>
  api.patch(`${base}/items/${id}`, { text }).then(r => r.data.data as { id: string; text: string });

export const markDeleted = (ids: string[]) => api.post(`${base}/mark-deleted`, { ids }).then(r => r.data.data as { deleted: number });
export const markNotDeleted = (ids: string[]) => api.post(`${base}/mark-not-deleted`, { ids }).then(r => r.data.data as { restored: number });

export const forgetEverything = (clearProfileText: boolean) =>
  api.post(`${base}/forget`, { confirm: 'FORGET', clearProfileText, disconnect: true })
    .then(r => r.data.data as { itemsErased: number; portalEntriesRemoved: number; profileFieldsCleared: string[] });

export const startLinkedInConnect = () => api.post(`${base}/connect`).then(r => r.data.data as { url: string });
export const disconnectLinkedIn = () => api.delete(`${base}/connection`).then(r => r.data.data);

export const TEXT_KINDS: readonly ArchiveKind[] = ['POST', 'ARTICLE', 'MEDIA', 'COMMENT'];

export interface Health {
  byKind: Partial<Record<ArchiveKind, { high: number; medium: number; low: number; outside: number; notRelevant: number; unchecked: number }>>;
  assessable: number;
  assessed: number;
  checkedByAi: number;
  high: number;
  medium: number;
  low: number;
  outsideProfessional: number;
  notRelevant: number;
  ai: { provider: string; model: string; local: boolean } | null;
}

export const getHealth = () => api.get(`${base}/assess/health`).then(r => r.data.data as Health);
export const runQuickCheck = () => api.post(`${base}/assess/rules`).then(r => r.data.data as { assessed: number });
export const runAiReview = (ids: string[], provider: string, runId?: string) =>
  api.post(`${base}/assess/ai`, { confirm: true, provider, ids, runId })
    .then(r => r.data.data as { runId: string; sent: number; assessed: number; skipped: number });
