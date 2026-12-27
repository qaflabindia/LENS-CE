import axios from 'axios';

const origin = import.meta.env.VITE_LIXEDIN_API_URL?.replace(/\/+$/, '') ?? '';
export const LENS_UI_URL = import.meta.env.VITE_LENS_UI_URL?.replace(/\/+$/, '') ?? 'http://localhost:5173';

export type ProfileType =
  | 'HUMAN'
  | 'PERSONA'
  | 'COMPANY'
  | 'BRAND'
  | 'PROJECT'
  | 'PRODUCT'
  | 'SERVICE'
  | 'PROGRAM'
  | 'SHOWCASE'
  | 'NEWSLETTER'
  | 'EVENT'
  | 'JOB';

export interface PioHeader {
  displayName: string;
  headline?: string | null;
  summary?: string | null;
  location?: string | null;
  profileLanguage: string;
  publicUrl: string;
  avatarUrl?: string | null;
  bannerUrl?: string | null;
  currentOrganization?: string | null;
  trustScore?: number | null;
  verificationStatus: 'SELF_DECLARED' | 'LENS_VERIFIED' | 'DLT_ANCHORED' | 'CERTIFIED' | 'SUSPENDED';
}

export interface PioAffiliation {
  id: string;
  tenantDid?: string | null;
  tenantName: string;
  role?: string | null;
  status: 'ACTIVE' | 'HISTORICAL' | 'REVOKED';
  source: 'EMPLOYMENT' | 'OWNER_ORG' | 'SELF_DECLARED';
  issuedAt?: string | null;
  revokedAt?: string | null;
}

export interface PioSection {
  id?: string;
  sectionType: string;
  displayOrder: number;
  visibility: string;
  data: Record<string, unknown>;
}

export interface PioOwnedResource {
  id: string;
  handle: string;
  type: ProfileType;
  displayName: string;
  summary?: string | null;
  safetyLabel?: string | null;
  publicUrl: string;
}

export interface PioAttestation {
  id: string;
  type: string;
  issuer?: string | null;
  issuedAt?: string | null;
  expiresAt?: string | null;
  revokedAt?: string | null;
  proofHash?: string | null;
}

export interface PioTrustEnvelope {
  badges: PioAttestation[];
  anchors: Array<{
    id: string;
    dltHash: string;
    sourceTenantDid: string;
    chainId?: string | null;
    blockNumber?: number | null;
    eventType: string;
    anchoredAt: string;
  }>;
}

export interface PioNetworkContext {
  layer: 'FIRST' | 'SECOND' | 'THIRD';
  label: '1st Layer' | '2nd Layer' | '3rd Layer';
  reason: string;
  mutualCount: number;
  tenantBridge?: string | null;
  allowedActions: string[];
}

export interface PioVersion {
  current: boolean;
  packageId?: string | null;
  sourceTenantDid?: string | null;
  issuedAt?: string | null;
  supersededBy?: string | null;
  revokedAt?: string | null;
}

export interface PioPublicDocument {
  schemaVersion: '1.0';
  pioDid: string;
  subjectType: ProfileType;
  handle: string;
  header: PioHeader;
  affiliations: PioAffiliation[];
  sections: PioSection[];
  ownedResources: PioOwnedResource[];
  attestations: PioAttestation[];
  trust: PioTrustEnvelope;
  network?: PioNetworkContext;
  version: PioVersion;
}

export type LixedinProfile = PioPublicDocument;
export type LixedinSection = PioSection;

export type ProfessionalClaimType =
  | 'IDENTITY_SUMMARY'
  | 'EXPERIENCE'
  | 'QUALIFICATION'
  | 'CERTIFICATION'
  | 'ACHIEVEMENT'
  | 'SKILL'
  | 'PROJECT_CONTRIBUTION'
  | 'PRODUCT_CONTRIBUTION'
  | 'SERVICE_OFFERING'
  | 'PUBLICATION'
  | 'VOLUNTEERING'
  | 'LANGUAGE'
  | 'INTEREST';

export type ClaimStatus = 'DRAFT' | 'ASSERTED' | 'CORROBORATED' | 'VERIFIED' | 'DISPUTED' | 'EXPIRED' | 'REVOKED';
export type DisclosureAudience = 'PUBLIC' | 'NETWORK' | 'APPROVED_ORGANIZATIONS' | 'NAMED_RECIPIENT' | 'PRIVATE';

export interface ProfessionalClaim {
  legacyKey?: string | null;
  id: string;
  subjectId: string;
  assertedById: string;
  type: ProfessionalClaimType;
  title: string;
  summary?: string | null;
  value: Record<string, unknown>;
  status: ClaimStatus;
  sourceType: 'SELF' | 'PERSON' | 'AGENT' | 'ORGANIZATION' | 'DOCUMENT_IMPORT' | 'FEDERATION';
  validFrom?: string | null;
  validUntil?: string | null;
  displayOrder: number;
  disclosurePolicy?: {
    id: string;
    name: string;
    audience: DisclosureAudience;
  } | null;
}

export interface ClaimInput {
  type: ProfessionalClaimType;
  title: string;
  summary?: string;
  value: Record<string, unknown>;
  status?: 'DRAFT' | 'ASSERTED';
  validFrom?: string;
  validUntil?: string;
  displayOrder?: number;
  audience?: DisclosureAudience;
}

export interface SearchResponse {
  data: LixedinProfile[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

export const api = axios.create({
  baseURL: origin,
  headers: { 'Content-Type': 'application/json' },
});

// Attach stored JWT to every request automatically
api.interceptors.request.use((config) => {
  const token = localStorage.getItem('lixedin-token');
  if (token) config.headers.Authorization = `Bearer ${token}`;
  return config;
});

export interface LoginResult {
  token: string;
  profile: { id: string; handle: string; displayName: string; type: string };
}

export async function authLogin(email: string, password: string): Promise<LoginResult> {
  const res = await api.post<{ data: LoginResult }>('/api/auth/login', { email, password });
  return res.data.data;
}

export interface RegisterResult {
  accountId: string;
  verifyEmailSent: boolean;
  verified: boolean;
}

export async function authRegister(displayName: string, email: string, password: string): Promise<RegisterResult> {
  const res = await api.post<{ data: RegisterResult }>('/api/auth/register', { displayName, email, password });
  return res.data.data;
}

export interface AuthConfig {
  lensLogin: boolean;
  emailDelivery: boolean;
  linkedinLogin: boolean;
}

export const LINKEDIN_SIGNIN_URL = `${origin}/api/auth/linkedin/start`;

export type LinkedInDraft = { registration: string; displayName: string };

export async function registerLinkedIn(input: LinkedInDraft & { handle: string; headline: string; location: string }) {
  const res = await api.post<{ data: LoginResult }>('/api/auth/linkedin/register', input);
  return res.data.data;
}

export async function exchangeLinkedInSignIn(code: string) {
  const res = await api.post<{ data: LoginResult | LinkedInDraft }>('/api/auth/linkedin/exchange', { code });
  return res.data.data;
}

export async function getAuthConfig(): Promise<AuthConfig> {
  const res = await api.get<{ data: AuthConfig }>('/api/auth/config');
  return res.data.data;
}

export const authVerifyEmail = (token: string) => api.post('/api/auth/verify-email', { token });
export const authResendVerification = (email: string) => api.post('/api/auth/resend-verification', { email });
export const authForgotPassword = (email: string) => api.post('/api/auth/forgot-password', { email });
export const authResetPassword = (token: string, newPassword: string) =>
  api.post('/api/auth/reset-password', { token, newPassword });

/** The server answers `{ error: string, code? }`; older routes answered `{ error: { message } }`. */
export function authErrorOf(err: unknown, fallback: string): { message: string; code?: string } {
  const data = (err as { response?: { data?: { error?: unknown; code?: string } } })?.response?.data;
  const error = data?.error;
  const message = typeof error === 'string' ? error : (error as { message?: string } | undefined)?.message;
  return { message: message ?? fallback, code: data?.code };
}

export async function updateMyProfile(fields: {
  displayName?: string;
  headline?: string;
  summary?: string;
  location?: string;
}): Promise<void> {
  await api.put('/api/me/profile', fields);
}

export interface RelationshipItem {
  id: string;
  type: 'FOLLOW' | 'CONNECT' | 'SUBSCRIBE' | 'BLOCK';
  status: 'ACTIVE' | 'PENDING' | 'ENDED';
}

export interface RelationshipState {
  follow: RelationshipItem | null;
  connect: RelationshipItem | null;
  subscription?: RelationshipItem | null;
  block?: RelationshipItem | null;
}

export async function checkRelationship(targetHandle: string): Promise<RelationshipState> {
  const res = await api.get<{ data: RelationshipState }>('/api/me/relationships/check', {
    params: { handle: targetHandle },
  });
  return res.data.data;
}

export async function followProfile(targetHandle: string): Promise<RelationshipItem> {
  const res = await api.post<{ data: RelationshipItem }>('/api/me/relationships/follow', { targetHandle });
  return res.data.data;
}

export async function connectProfile(targetHandle: string, note?: string): Promise<RelationshipItem> {
  const res = await api.post<{ data: RelationshipItem }>('/api/me/relationships/connect', { targetHandle, note });
  return res.data.data;
}

export async function removeRelationship(id: string): Promise<void> {
  await api.delete(`/api/me/relationships/${id}`);
}

export async function loginWithLensSsoToken(ssoToken: string): Promise<LoginResult> {
  const loginRes = await api.post<{ data: LoginResult }>('/api/auth/lens-sso', { ssoToken });
  return loginRes.data.data;
}

export async function searchProfiles(params: { layer?: string; q?: string; type?: string; page?: number; limit?: number }) {
  const response = await api.get<SearchResponse>('/api/public/search', {
    params: {
      layer: params.layer || undefined,
      q: params.q || undefined,
      type: params.type || undefined,
      page: params.page ?? 1,
      limit: params.limit ?? 24,
    },
  });
  return response.data;
}

export async function getProfile(handle: string) {
  const response = await api.get<{ data: LixedinProfile }>(`/api/public/profiles/${handle}`);
  return response.data.data;
}

export async function getProfileClaims(handle: string): Promise<ProfessionalClaim[]> {
  const response = await api.get<{ data: ProfessionalClaim[] }>(`/api/public/profiles/${handle}/claims`);
  return response.data.data;
}

export async function getMyClaims(): Promise<ProfessionalClaim[]> {
  const response = await api.get<{ data: ProfessionalClaim[] }>('/api/me/claims');
  return response.data.data;
}

export async function createMyClaim(input: ClaimInput): Promise<ProfessionalClaim> {
  const response = await api.post<{ data: ProfessionalClaim }>('/api/me/claims', input);
  return response.data.data;
}

export async function updateMyClaim(
  claimId: string,
  input: Partial<Omit<ClaimInput, 'type' | 'status'>> & { status?: 'DRAFT' | 'ASSERTED' | 'REVOKED' },
): Promise<ProfessionalClaim> {
  const response = await api.put<{ data: ProfessionalClaim }>(`/api/me/claims/${claimId}`, input);
  return response.data.data;
}

export async function deleteMyClaim(claimId: string): Promise<void> {
  await api.delete(`/api/me/claims/${claimId}`);
}

export interface AudienceShare { label: string; share: number }
export interface AudienceBucket { label: string; posts: number; median: number; early: boolean }

export interface AudiencePerson {
    name: string; headline: string | null; company: string | null; country: string | null;
    categories:string[]; connectedMonth?:string; lastActivity:string; industry:string|null; followers: number | null; seniority: string; interactions: number; sources: Array<'LIXEDIN' | 'LINKEDIN'>;
  }

export interface AudienceReport {
  network?: {companies?:Array<{name:string;count:number}>|null;activeFollows?:number|null;outgoing?:number|null;unidentified?:number|null}|null;
  classifications?:Array<{assessedBy:string|null;relevance:string|null;sphere:string|null;count:number}>;
  coverage: {
    publishing:{textPosts:number;formats:AudienceShare[];openers:AudienceShare[];lengths:AudienceShare[];weekdays:AudienceShare[]};
    activity: {posts:number;articles:number;reposts:number;comments:number;reactions:number;media:number;votes:number};
    connections:number; invitations:number; responses:number; reactions:number; comments:number; responders:number;
    linkedinFollowers:number|null; lixedinFollowers:number;
    employers:number; industries:number; countries:number; followerCounts:number; connectionCounts:number;
    months:Array<{month:string;connections:number; invitations:number; responses:number; posts:number; articles:number; reposts:number}>;
  };
  generatedAt: string;
  summary: string;
  scores: { aqs: number; dmScore: number; authenticity: number; composition: number; consistency: number | null };
  stats: {
    followers: number | null; combinedReach: number | null; engagersSeen: number; engagersAnalyzed: number;
    medianEngagerReach: number | null; medianConnections: number | null; realEngagement: number; vpPlus: number;
    concentrationRisk: number | null; repeatEngagers: number | null; postsPerWeek: number | null; postCount: number; windowDays: number;
    trend: { label: string; pct: number };
  };
  signals: Array<{ label: string; share: number | null }>;
  seniority: AudienceShare[];
  industries: AudienceShare[];
  companies: AudienceShare[];
  countries: AudienceShare[];
  brandFit: { verdict: string; categories: string[] };
  sponsored: { low: number; high: number; effectiveCpm: number; estImpressions: number; basedOnPosts: number } | null;
  revision:string;
  peopleCount:number;
  levels:string[];
  kinds:string[];
  employers:Array<[string, number]>;
  employerCount:number;
  playbook: {
    insights: Array<{ title: string; detail: string }>;
    openers: AudienceBucket[]; formats: AudienceBucket[]; lengths: AudienceBucket[]; weekdays: AudienceBucket[];
    topPosts: Array<{ text: string; postedAt: string; engagement: number }>;
    dynamics: { beyondLike: number | null; commentShare: number | null; reactionMix: AudienceShare[] };
  };
  sources: { lixedinInteractions: number; linkedinResponses: number };
}

export interface LinkedInResponseInput {
  externalId: string;
  kind: 'REACTION' | 'COMMENT' | 'SHARE' | 'CONNECT' | 'MESSAGE';
  reactionType?: string;
  postRef?: string;
  postText?: string;
  postedAt?: string;
  occurredAt: string;
  actorName: string;
  actorHeadline?: string;
  actorCompany?: string;
  actorIndustry?: string;
  actorCountry?: string;
  actorFollowers?: number;
  actorConnections?: number;
  actorVerified?: boolean;
  actorPremium?: boolean;
}

export async function importLinkedInResponses(responses: LinkedInResponseInput[]): Promise<number> {
  const res = await api.post<{ data: { imported: number } }>('/api/me/audience/linkedin-responses', { responses });
  return res.data.data.imported;
}

export async function getAudienceSettings(): Promise<{ linkedinHandle: string | null; linkedinFollowers: number | null } | null> {
  const res = await api.get<{ data: { linkedinHandle: string | null; linkedinFollowers: number | null } | null }>('/api/me/audience/settings');
  return res.data.data;
}

export async function saveAudienceSettings(input: { linkedinHandle: string | null; linkedinFollowers: number | null }): Promise<void> {
  await api.put('/api/me/audience/settings', input);
}
