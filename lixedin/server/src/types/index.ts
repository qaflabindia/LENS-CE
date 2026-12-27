import type { Request } from 'express';
import type { PublicProfile, AdminUser } from '@prisma/client';

// ── Auth context ───────────────────────────────────────────────────────────

export interface AuthenticatedRequest extends Request {
  actor?: PublicProfile;
  accountId?: string;
}

export interface AdminRequest extends Request {
  admin?: AdminUser;
}

// ── Publication package ────────────────────────────────────────────────────

export type LixedinEventType =
  | 'HUMAN_PROFILE_PUBLISH'
  | 'HUMAN_PROFILE_UPDATE'
  | 'AGENT_PROFILE_PUBLISH'
  | 'AGENT_PROFILE_UPDATE'
  | 'UNPUBLISH';

export interface DltProof {
  hash: string;
  chainId: string;
  blockNumber: number;
  anchoredAt: string; // ISO 8601
}

export interface PublicSectionPayload {
  sectionType: string;
  displayOrder: number;
  visibility: 'PUBLIC' | 'CONNECTIONS_ONLY';
  data: Record<string, unknown>;
}

export interface HumanPublicPayload {
  firstName: string;
  lastName: string;
  pronouns?: string;
  headline?: string;
  summary?: string;
  location?: string;
  country?: string;
  industry?: string;
  openTo: {
    work: boolean;
    hire: boolean;
    services: boolean;
    projects: boolean;
  };
  publicEmail?: string;
  websiteUrl?: string;
  sections: PublicSectionPayload[];
}

export interface PersonaPublicPayload {
  roleTitle: string;
  rolePurpose: string;
  capabilitySummary?: string;
  agentClass: string;
  agentVersion?: string;
  autonomyLevel: 'SUPERVISED' | 'SEMI_AUTONOMOUS' | 'AUTONOMOUS';
  riskClassification: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  trustScore?: number;
  certificationStatus: string;
  auditStatus: string;
  governanceSummary?: string;
  ownerOrgHandle?: string;
  supervisorHandle?: string;
  sections: PublicSectionPayload[];
}

export interface LixedinPublicationPackage {
  schemaVersion: '1.0';
  packageId: string;
  eventType: LixedinEventType;
  sourceTenantDid: string;
  subjectDid: string;
  subjectType: 'HUMAN' | 'PERSONA';
  proposedHandle: string;
  publicPayload: HumanPublicPayload | PersonaPublicPayload;
  dltProof: DltProof | null;
  issuedAt: string;
  nonce: string;
  signature: string;
}

export interface UnpublishPackage {
  packageId: string;
  sourceTenantDid: string;
  subjectDid: string;
  reason: 'OWNER_REQUEST' | 'TENANT_UNPUBLISH' | 'POLICY_VIOLATION';
  issuedAt: string;
  nonce: string;
  signature: string;
}

// ── Portable PIO public document ──────────────────────────────────────────

export type PioSubjectType =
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

export type PioNetworkLayer = 'FIRST' | 'SECOND' | 'THIRD';

export type PioAllowedAction =
  | 'VIEW_PROFILE'
  | 'VIEW_PROOF'
  | 'FOLLOW'
  | 'CONNECT'
  | 'REQUEST_INTRO'
  | 'MESSAGE'
  | 'ENDORSE'
  | 'RECOMMEND';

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
  visibility: 'PUBLIC' | 'CONNECTIONS_ONLY' | 'OWNER_ONLY';
  data: Record<string, unknown>;
}

export interface PioOwnedResource {
  id: string;
  handle: string;
  type: PioSubjectType;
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
  layer: PioNetworkLayer;
  label: '1st Layer' | '2nd Layer' | '3rd Layer';
  reason: string;
  mutualCount: number;
  tenantBridge?: string | null;
  allowedActions: PioAllowedAction[];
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
  subjectType: PioSubjectType;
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

// ── API response helpers ───────────────────────────────────────────────────

export interface ApiSuccess<T> {
  data: T;
}

export interface ApiError {
  error: string;
  message?: string;
}

export interface PaginatedResult<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  hasMore: boolean;
}

// ── Config ─────────────────────────────────────────────────────────────────

export interface AppConfig {
  port: number;
  nodeEnv: string;
  databaseUrl: string;
  jwtSecret: string;
  jwtExpiresIn: string;
  adminJwtSecret: string;
  adminJwtExpiresIn: string;
  bcryptRounds: number;
  rateLimitWindowMs: number;
  rateLimitMax: number;
  ingestReplayWindowSeconds: number;
  baseUrl: string;
}
