# LixedIn Portability Anchor Matrix

> **Last reconciled:** 2026-06-18
> **Reconciliation scope:** LENS `/exchange`, LENS publisher/outbox, standalone LixedIn API, standalone LixedIn UI, and LixedIn MCP server.
> Marketplace remains the main deferred product slice.

---

## Standalone website update · 19 December 2026

The following browser checks used temporary accounts and an isolated PostgreSQL database. The table records the standalone site’s current behavior. Earlier cross-app notes below describe the June baseline.

| Area | Working path | Limits |
| --- | --- | --- |
| Discovery | `/` searches names, handles, headlines and public skills. Signed-in members can filter by network layer before pagination. | A tenant bridge depends on completed publication records. |
| Profile | `/:handle` shows public sections, resources, claims, trust evidence, network context and posts. `/me` edits the profile and manages sections, claims and owned pages. | A private claim and a private page each require a separate action to become public. Analytics display stored snapshots when available. |
| Archive | `/privacy` imports the LinkedIn ZIP. Review before applying updates. Projects, publications and visible recommendations require individual selection. | Hidden recommendations are skipped. Updating a profile can make the selected information public. |
| Audience | `/me/audience?tab=import` imports new private archive items, updates changed connections and invitations in batches of 500, and records company names and follow counts. The timeline opens connection cohorts. The company chart uses exact employer matches after trimming and case folding. | No AI calls during import. No private message content. Unmatched companies may reflect naming differences. Member follows are outbound. Incoming post responses and LinkedIn analytics require separate sources. |
| Relationships | `/me/network` handles invitations, connections, follows, subscriptions and blocks. `/me/notifications` shows events and read state. | LixedIn relationships are local to the exchange. A cross-tenant graph mirror remains unresolved. |
| Conversations | `/me/messages` supports threads, replies, read state, mute and archive. | Sending requires a current connection. Messages are server stored. |
| Publishing | Owners can create, edit and remove public text posts on their profile. | Live LENS outbox delivery, reverse sync and external LinkedIn OAuth were not exercised in this browser run. |

Validation included 120 service tests, five mocked LENS projection and synchronization tests, UI/API/MCP builds, local Docker health checks and desktop and mobile browser checks. Phase 6 remains gated by the legal and compliance review in the exchange plan.

## Purpose

This matrix is the reconciliation anchor between the LENS `/exchange` client and the standalone public LixedIn Exchange server.

The development rule is:

> No `/exchange` feature is complete until its private LENS implementation and public Exchange implementation are developed as a paired slice: private edit/governance, public-safe projection, signed publication, redundant public storage, and public rendering.

The PIO is not a tenant-local profile page. It is a portable identity object carried by an individual or Persona across LENS tenants, with public-safe redundancy on the Exchange server.

---

## System Boundary

| Surface | Responsibility | Must not do |
|---|---|---|
| LENS `/exchange` | Private tenant control plane for PIO creation, editing, governance, publish/unpublish, Persona Passport management, tenant context, and private approvals. | It must not host public `/lixedin` browsing routes or public profile pages. |
| LENS publisher | Produces the public-safe portable PIO package, signs it, and sends it through the outbox. | It must not send private HR fields, prompts, credentials, buyer data, memory, or tenant-only governance internals. |
| LixedIn API | Public Exchange server of record for redundant signed PIO projections, public graph, discovery, proofs, feed, messaging, and networking. | It must not fetch private data from LENS or become a tenant admin console. |
| LixedIn UI | Public networking and PIO rendering product with 1st, 2nd, and 3rd layer network context. | It must not expose edit, publish, unpublish, tenant governance, or private management controls. |

---

## Current Code Anchors

| Area | Anchor |
|---|---|
| LENS `/exchange` route | `client/src/App.tsx` route `/exchange` |
| LENS `/exchange` UI | `client/src/pages/ExchangePage.tsx` |
| LENS tenant exchange API | `server/src/routes/lix.routes.ts` |
| LENS intelligence exchange API | `server/src/routes/intelligence-exchange.routes.ts` |
| LENS human PIO service | `server/src/services/lix-profile.service.ts` |
| LENS tenant exchange hub service | `server/src/services/exchange-profile.service.ts` |
| LENS Persona Passport service | `server/src/services/agentic-persona-profile.service.ts` |
| LENS public-safe projection | `server/src/services/lixedin-projection.service.ts` |
| LENS signing + POST publisher | `server/src/services/lixedin-publisher.service.ts` |
| LENS durable outbox | `server/src/services/lixedin-outbox.service.ts` |
| LENS outbox job | `server/src/jobs.ts` |
| LENS outbox schema | `server/prisma/schema.prisma` model `LixedinPublicationOutbox` |
| Public Exchange API routes | `lixedin/server/src/app.ts` |
| Public ingest routes | `lixedin/server/src/routes/ingest.routes.ts` |
| Public read routes | `lixedin/server/src/routes/public.routes.ts` |
| Public owner routes | `lixedin/server/src/routes/me.routes.ts` |
| Public publication service | `lixedin/server/src/services/publication.service.ts` |
| Public profile service | `lixedin/server/src/services/profile.service.ts` |
| Public relationship service | `lixedin/server/src/services/relationship.service.ts` |
| Public message service | `lixedin/server/src/services/message.service.ts` |
| Public content service | `lixedin/server/src/services/content.service.ts` |
| Public handle service | `lixedin/server/src/services/handle.service.ts` |
| Public schema | `lixedin/server/prisma/schema.prisma` |
| Public UI | `lixedin/ui/src/App.tsx` |
| Public UI API client | `lixedin/ui/src/api.ts` |
| Docker services | `docker-compose.yml` services `lixedin_postgres`, `lixedin_api`, `lixedin_ui`, `lixedin_mcp` |
| MCP server | `lixedin/mcp/src/index.ts` + `lixedin/mcp/src/lib/lixedin-client.ts` |

---

## Plan Phase Progress

| Phase | Scope | Status | Notes |
|---|---|---|---|
| **1 — Foundation** | Scaffold, schema, ingest, public read, auth, MCP, LENS integration | ✅ **Done** | LENS outbox, projection, signing, public ingest/read, auth, admin foundation, and MCP server are present. |
| **2 — Graph + Feed** | Follow, connect, subscribe, activity feed, notifications, content | Implemented for text posts | Public posts are editable by their author. |
| **3 — Rich Profiles** | Owned resources, service offerings, recommendations | Partial | Profile sections, visible recommendations and owned pages render. Relationship-backed recommendation proofs remain open. |
| **4 — Messaging** | Threads, block, mute, message notifications | Implemented | The authenticated inbox uses the relationship-gated API. |
| **5 — Public UI** | Directory, profile renderer, search, owner tools | Partial | Remaining work includes a full version timeline, cross-app status and paired contract fixtures. |
| **6 — Marketplace** | Delegate, hire, certify, contract, dispute | ❌ **Not started** | Awaiting legal/compliance review gate. |

---

## Build Step Verification (Plan §12)

| Step | Description | Status | Verified against |
|---|---|---|---|
| 1 | Scaffold: dirs, `package.json`, `tsconfig.json`, Dockerfiles | ✅ | Files present; both `lixedin/server` and `lixedin/mcp` build clean (0 TS errors). |
| 2 | Express foundation: `app.ts`, `index.ts`, `prisma.ts`, `errorHandler`, `health` route | ✅ | All present; `GET /health` wired. |
| 3 | Admin seed + TrustedPublisher registration | ✅ | `seed-admin.ts` script exists; `protectAdmin` middleware in `auth.middleware.ts`; `generateKeyPair` endpoint added (plan bonus). |
| 4 | Ingestion pipeline: `signature.ts`, `verifyTenantSignature` middleware, `publication.service.ts`, ingest routes | ✅ | Signature library in `lib/signature.ts` (not `services/`); all 4 ingest routes present including `GET /status/:packageId`; 8 documented signing bugs fixed. |
| 5 | Public read endpoints: `profile.service.ts`, `search.service.ts`, `public.routes.ts` | ✅ | All present; FTS uses a materialized `search_vector` column, trigger, and GIN index. |
| 6 | Public auth + native signup: `auth.service.ts`, `auth.controller.ts`, `auth.routes.ts`, `auth.middleware.ts` | ✅ | All present; forgot-password and reset-password also built. |
| 7 | Me endpoints: profile update, sections, analytics, notifications, agent profile creation | ✅ | Full CRUD present including owned resources, relationships, content, and messages (beyond plan scope). |
| 8 | Relationship endpoints: follow, connect, accept, remove, block, unblock, subscribe | ✅ | All present; subscribe added beyond spec. |
| 9 | MCP server: `lixedin-client.ts`, 10 tools, stdio transport | ✅ | All 10 tools defined and dispatched in `index.ts`; `lixedin-client.ts` has all 10 matching methods. Individual `tools/` files not split out (inlined in `index.ts` — see Gap #S2). |
| 10 | LENS integration: outbox schema, projection, publisher, drain cron, hooks in `LixProfileService` | ✅ | All present; profile, employment, skills, education, certification, project, language, and online-profile mutations enqueue updates when the PIO is deployed to LixedIn. |
| 11 | Content + activity feed: `POST /api/me/content`, `GET /api/public/*/:handle/feed` | ✅ | Both implemented; feed route is `/api/public/humans/:handle/feed` and `/api/public/agents/:handle/feed`. |
| 12 | Production hardening: Zod validation, `x-request-id`, auth guards review | ✅ | Zod on all me/ingest/auth bodies; `X-Request-Id` header in `app.ts`; rate limiter middleware applied. |

---

## Known Gaps from Plan

| ID | Where | Gap | Impact | Fix |
|---|---|---|---|---|
| **S1** | `lixedin/mcp/src/index.ts` | MCP tool definitions and dispatch logic are inlined in `index.ts` rather than split into `src/tools/` files as originally sketched. All 10 tools dispatch correctly. | Maintainability only; no runtime impact. | Keep inline while the tool set is small; split into individual tool modules when the MCP surface grows. |
| **S2** | `lixedin/server/src/services/` | `analytics.service.ts` does not exist as a separate file. Analytics is handled inline through profile/me services. | No impact at runtime. | Optional extraction if analytics logic becomes large enough to deserve its own service boundary. |
| **S3** | Messaging | Resolved | Authenticated inbox and threads | See `lixedin/ui/src/Workspace.tsx`. |
| **S4** | Activity | Resolved for text posts | Public feed and owner controls | See `lixedin/ui/src/Workspace.tsx`. |
| **S5** | PIO contract governance | Private LENS DTOs, public API DTOs, and public UI DTOs are structurally aligned by convention, not by shared reconciliation fixtures. | Future changes can drift silently. | Add contract fixtures for `PioPublicDocument`, `PioSection`, `PioTrustEnvelope`, `PioNetworkContext`, and `PioVersion`. |

---

## Anchor Point Matrix

| ID | Capability | LENS `/exchange` client anchor | LENS API/service/schema anchor | Portable PIO contract expectation | Public Exchange server anchor | Public UI anchor | Current status | Gap / required fix |
|---|---|---|---|---|---|---|---|---|
| PIO-001 | PIO directory/search | `ExchangePage.tsx` loads `/intelligence-exchange/profiles`, `/lix/profile`, `/lix/directory`, `/lix/personas`. Directory cards render `ExchangeProfile`. | `server/src/routes/intelligence-exchange.routes.ts`, `server/src/routes/lix.routes.ts`; services `ExchangeProfileService`, `LixProfileService`, `AgenticPersonaProfileService`. | Directory results must map to a portable `PioDirectoryItem` with `pioDid`, `subjectType`, `handle`, `displayName`, `headline`, `tenantAffiliations`, `networkLayer`, and public visibility. | `lixedin/server/src/routes/public.routes.ts` `/search`; `SearchService` uses materialized `search_vector` with GIN index. | `lixedin/ui/src/App.tsx` search + profile card. | ✅ Search working both sides. Public profile fetches can compute viewer network context through optional auth. | Continue enriching search cards with tenant affiliation and network-layer context where viewer identity is available. |
| PIO-002 | Human PIO identity header | `ProfileHero`, `HumanProfileBody`, `MyIdentityCard`. | `LixProfileService.getMyLensProfile`, `updateMyLensProfile`; `ProfessionalIdentityObject` schema fields. | Canonical header: `pioDid`, `displayName`, `headline`, `location`, `profileLanguage`, `publicUrl`, `currentTenant`, `trustScore`, `verificationStatus`. | `PublicProfile`, `HumanProfile`, `TrustBadge`, `VerificationAnchor`; `/api/public/profiles/:handle`; `PioDocumentService.toDocument()`. | `lixedin/ui/src/App.tsx` profile hero. | ✅ Header present both sides. Public side uses `PioDocumentService` which builds from DB state. Slightly thinner than LENS hero. | No blocking gap. Add `employmentContinuity` field to public header (Phase 3). |
| PIO-003 | Publish/unpublish state | `/exchange` calls `/lix/profile/publish` and `/lix/profile/unpublish`; Persona publish uses `/lix/personas/:personaId/publish`. | `lix.routes.ts`; `LixProfileService.publishMyLensProfile`, `unpublishMyLensProfile`; `AgenticPersonaProfileService.publishPassport`, `unpublishPassport`; outbox service. | Publish emits signed event with `eventType`, `sourceTenantDid`, `subjectDid`, `subjectType`, `proposedHandle`, `issuedAt`, `nonce`, `signature`, and version anchor. | `ingest.routes.ts` `/human-profile`, `/agent-profile`, `/unpublish`, `/status/:packageId`; `PublicationService`. | Public UI does not render publish state (correct per boundary rule). | ✅ Working end-to-end for both human and persona. | Add publication status feedback in LENS Exchange UI (pending/sent/failed + canonical public URL) — PIO-025. |
| PIO-004 | Outbox durability | No direct UI, but `/exchange` expects publish to become public. | `LixedinPublicationOutbox`, `LixedinOutboxService.enqueue/drain`; `jobs.ts` 30-second drain; retry up to 5 attempts; UPDATE debounce via upsert. | Every public PIO change gets a durable queued event and retry semantics. | `PublicationEventLog` tracks accepted packages with `PENDING/PROCESSING/COMPLETED/FAILED/REJECTED` states. | Public UI indirectly depends on completed ingest. | ✅ Working. Outbox, drain, retry, and published-profile update hooks are present. | Add richer LENS-side status display for pending/sent/failed outbox entries. |
| PIO-005 | Public-safe projection | Edit modal manages fields; publish sends projection. | `LixedinProjectionService.buildHumanPayload`, `buildPersonaPayload`; `LixedinPublisherService`. | Projection must be the single source for what is public and must exclude private HR data, prompts, credentials, memory, and tenant-only internals. All redaction rules from plan §7 apply. | `PublicationService` ingests package into `PublicProfile`, type-specific profile, sections, badges, anchors. | Public UI renders whatever public API returns. | ✅ Projection exists and covers all section types from plan §7. | Formalize projection contract tests so both sides cannot silently drift. |
| PIO-006 | Employment history | Edit tabs in `/exchange`; `POST /lix/employment`, `DELETE /lix/employment/:id`. | `lix.routes.ts` self-service `/employment` endpoints plus `/employment/attach` and `/employment/detach`; `LixProfileService` employment methods. | Public PIO shows public-safe employment continuity; no salary, no private HR data. | Encoded as `EXPERIENCE` section and/or public affiliation context depending on source. | Public profile section renderer displays EXPERIENCE section generically. | ✅ LENS client/server route pairing and outbox hooks are present. | Add first-class public EXPERIENCE component for richer public UI parity. |
| PIO-007 | Education | Edit modal education tab; `POST /lix/education`, `DELETE /lix/education/:id`. | `lix.routes.ts` `/education`; `LixProfileService.addEducation/deleteEducation`; projection maps EDUCATION section. | Portable section `EDUCATION` with institution, degree, field, dates. | `ProfileSection` `sectionType=EDUCATION`. | Public generic section renderer. | ✅ Path match is clean. Outbox hook present. | Public UI needs first-class education component (Phase 5). |
| PIO-008 | Skills and attestations | Edit modal skills tab; `POST /lix/skills`, `DELETE /lix/skills/:id`; also `POST /lix/skills/attest` for task-derived. | `lix.routes.ts` self-service `/skills` endpoints plus `/skills/attest`, `/skills/mine`, `/skills/task-derived`; projection maps SKILLS section. | Skills must carry source: self, task-derived, employer attestation, certification. | `ProfileSection` `SKILLS`; `TrustBadge` for attestations. | Public generic section renderer. | ✅ LENS client/server route pairing and outbox hooks are present. | Add first-class public skill/attestation cards. |
| PIO-009 | Certifications | Edit modal certifications tab; `POST /lix/certifications`, `DELETE /lix/certifications/:id`. | `LixProfileService.addCertification/deleteCertification`; projection maps CERTIFICATIONS. | Portable section with credential URL, issuer, dates, expiry, tenant verification when present. | `ProfileSection` `CERTIFICATIONS`. | Public generic section renderer. | ✅ Path match is clean. Outbox hook present. | Add certificate-specific public renderer and proof/verification links (Phase 5). |
| PIO-010 | Projects | Edit modal more/projects; `POST /lix/projects`, `DELETE /lix/projects/:id`. | `LixProfileService.addProject/deleteProject`; projection maps PROJECTS. | Portable projects; must distinguish personal project section from owned Exchange project resource. | `ProfileSection` `PROJECTS`; `PublicProfile.type=PROJECT` for owned resources. | Public UI has type filter `PROJECT`, but profile body uses generic section renderer. | ✅ Path match is clean. Outbox hook present. | Separate PIO section project from owned project resource in public UI (Phase 3). |
| PIO-011 | Languages | Edit modal more/languages; `POST /lix/languages`, `DELETE /lix/languages/:id`. | `LixProfileService.addLanguage/deleteLanguage`; projection maps LANGUAGES. | Portable language section with proficiency. | `ProfileSection` `LANGUAGES`. | Public generic renderer. | ✅ Path match clean. Outbox hook present. | Public first-class component optional, lower priority (Phase 5). |
| PIO-012 | Online profiles | Edit modal; `POST /lix/online-profiles`, `DELETE /lix/online-profiles/:id`. | `lix.routes.ts`; `LixProfileService.addOnlineProfile/deleteOnlineProfile`. | Public-safe external links only; no private contact details. | Current public schema can encode as `ProfileSection` or `HumanProfile.websiteUrl`. | Not rendering as first-class in public UI. | ✅ Path match clean. Outbox hook present. | Add `ONLINE_PROFILES` section or map into `FEATURED/ABOUT` consistently in public UI (Phase 5). |
| PIO-013 | Recommendations | `/exchange` types include recommendations. | Projection maps RECOMMENDATIONS section. | Must carry recommender identity, relationship, date, and verification/visibility. | `ProfileSection` `RECOMMENDATIONS`; `RelationshipType.RECOMMEND` in schema. | Public generic renderer. | 🔶 Partial. Schema exists both sides. Public relationship-backed recommendation cards not built. | Add recommendation cards and connect to relationship/attestation proof (Phase 3). |
| PIO-014 | Trust badges and DLT anchors | `NetworkPanel`, `MyIdentityCard`, Persona trust/audit panels. | LENS profile fields include `profileDltHash`, `profileDltAnchorTxId`; publisher includes `dltProof`. | Public PIO must show trust tier, anchor hash, issuing tenant, event type, and supersede/revocation state. | `TrustBadge`, `VerificationAnchor`; `/proofs/:dltHash`; `/profiles/:handle/trust-badge`. `PioDocumentService` builds trust envelope. | Public profile trust panel renders badges and anchors. | ✅ Mostly present both sides. | Add superseded/revoked version display and link each profile version to proof (Phase 5). |
| PIO-015 | Persona Passport header | `PersonaProfileBody`, `ProfileHero`, publish button. | `AgenticPersonaProfileService`; schema `AgenticPersonaProfile`; `/lix/personas`. | Persona public document: role, purpose, class, version, risk, autonomy, owner org, supervisor handle, trust score. | `PublicProfile.type=PERSONA`; `PersonaProfile`; persona-only `ProfileSection` types. | Public profile page handles PERSONA type icon but no rich passport UI. | 🔶 Partial. Backend fully present. Public UI renders generic sections. | Port read-only Persona Passport renderer from `/exchange` into `lixedin/ui` (Phase 5). |
| PIO-016 | Persona control boundary | `/exchange` renders control boundary, guarantees, governance, hidden prompt safety. | `AgenticPersonaProfileService.publicPassportPayload`; `buildPersonaPayload`. | Public-safe control boundary: data access, tool rights, financial authority, audit coverage, hidden data guarantees. | `ProfileSection` types `AUTONOMY_BOUNDARY`, `GOVERNANCE_SUMMARY`, `TRUST_METRICS`, `AUDIT_HISTORY`. | Generic sections rendered. | ✅ Backend present through sections. | Create first-class public Persona control-boundary component (Phase 5). |
| PIO-017 | Owned assets | `OwnedAssetsSection`, `AssetCard`; `/intelligence-exchange/profiles/:id/assets`. | `ExchangeProfileService.addOwnedAsset`, `syncHumanOwnedAssets`; `lixedin/server ProfileService.createOwnedResource`. | Portable child resources: company, project, newsletter, job, Persona, each with owner relation and safety label. | `PublicProfile` resource types; `RelationshipType.OWN`; `/api/me/resources` CRUD routes fully present. | Public UI type filter works but owner graph not displayed. | 🔶 Partial. All server-side routes present. `/api/me/resources` supports full CRUD + sections + recommendations. | Public UI must show "Owned by" and render asset cards on PIO profile (Phase 3). |
| PIO-018 | Company/project/newsletter/job public pages | `/exchange` can manage/display owned assets. | `ExchangeProfileService`, profile service. | Each owned resource is a public profile with type, owner relation, sections, recommendations. | Public routes for all types: `/companies/:handle`, `/projects/:handle`, `/newsletters/:handle`, `/jobs/:handle`, `/events/:handle`. | Public UI has generic `/:handle` route only — no type-specific renderers. | 🔶 Partial. Server routes wired. Public UI uses generic profile layout. | Add polymorphic resource renderer or type-specific components (Phase 3). |
| PIO-019 | Intra-tenant networking | `/exchange` directory includes tenant-local profiles. | `ExchangeProfileService.listProfiles`; `/lix/org/:orgId/team`. | Network layer labels direct same-tenant relationships as `1st Layer`. | Relationship schema present; no tenant-aware layer model in public server. | No network layer badges in public UI. | ❌ Missing in public server and UI. | Add `networkLayer` and `networkReason` API fields for authenticated viewer contexts (Phase 2). |
| PIO-020 | Inter-tenant networking | LENS multi-tenant concept. | `sourceTenantDid` in `TrustedPublisher`; affiliations in publication package. | Network layer exposes cross-tenant verified path: tenant affiliation, mutual connection, shared Persona, or employer history. | `TrustedPublisher`, `PublicationEventLog`, `Relationship` all present in schema. | Missing from public UI. | ❌ Missing. Schema foundations exist. API layer and UI not built. | Add tenant affiliation model and route to resolve 2nd layer paths (Phase 2). |
| PIO-021 | Outside-tenant networking | Public profiles discoverable without LENS login. | Public package only. | 3rd layer open Exchange profiles discoverable with limited actions until claimed/authenticated. | Public `/search`, `/profiles/:handle`; optional viewer auth enables network context. | Public UI search, profile view, network badge, and follow/connect CTAs are present. | ✅ Basic open discovery and authenticated relationship actions are working. | Continue refining trust-path explanation and action availability per network layer. |
| PIO-022 | Connection request | `/exchange` calls `POST /intelligence-exchange/connections`; `ExchangeProfileService.requestConnection`. Separate LixedIn server has `POST /api/me/relationships/connect`. | LENS-side and public-side relationship stores remain separate. | Portable graph should converge on public server relationship graph for cross-tenant networking. | `Relationship` schema; `/api/me/relationships/connect` fully implemented including accept, remove, block, unblock. | Public UI has follow/connect/remove state handling for signed-in users. | 🔶 Split authority remains. Public-side relationship UX is now present. | Decide source of truth for cross-tenant relationship state. Likely: public Exchange server is authoritative; LENS shows mirrored state. |
| PIO-023 | Messaging | Not yet exposed in LENS Exchange UI. | LENS may have separate tenant messages. | Messages require active connection; not part of public PIO snapshot. | `MessageThread`, `Message`, `MessageThreadParticipant`; full `/api/me/messages` route set with thread, send, read, mute, archive. | Authenticated inbox and thread actions. | Implemented | Verify cross-app navigation. |
| PIO-024 | Feed/content | LENS `/exchange` does not yet expose content creation. | LENS internal content routes not mirrored in `/exchange`. | Public content belongs to PIO/resource profile, visibility-aware. | `ContentItem` schema; `POST /api/me/content`; `GET /api/public/*/:handle/feed` routes present for humans and agents. | Profile activity with owner controls. | Implemented for public text posts | Rich media authoring remains open. |
| PIO-025 | Public URL handoff | `/exchange` stores and renders `lixedinProfileUrl` where available. | `ExchangeProfileService.computeLixedinProfileUrl`; `LIXEDIN_UI_URL`; publisher returns handle/packageId/public URL from ingest. | LENS must always show canonical public URL from public Exchange server after publish. | Ingest returns handle/publicUrl; profile route resolves handle. | `lixedin/ui` canonical route `/:handle` accessible. | ✅ Public URL handoff is present for published human and Persona profiles. | Add outbox status detail beside the public link for pending/retry states. |
| PIO-026 | Versioning and redundancy | Not visible in UI. | Outbox has packageId; publisher sends signed packages with `nonce`/`issuedAt`/`signature`. | Public Exchange must retain signed version history: current, superseded, revoked, source tenant, issuedAt, packageId, dlt hash. | `PublicationEventLog` exists with packageId, eventType, processingStatus, receivedAt, processedAt. `VerificationAnchor` with supersededById. No first-class `PioVersion` display. | No version timeline in public UI. | 🔶 Partial. Audit trail present through logs and anchors. No user-visible version model. | Add `PioVersion` display in public profile and LENS Exchange (Phase 3). |
| PIO-027 | Revocation/supersede | Publish/unpublish exists and hooks outbox. | `UNPUBLISH` event in outbox; `LixedinOutboxService.enqueue(did, 'UNPUBLISH')`. | Revocation should reserve handle via tombstone and mark attestation revoked without erasing history. | `ProfileTombstone` model present with `TombstoneReason` enum; `AnchorEventType.REVOCATION` exists. | No revoked/superseded state rendered in public UI. | ✅ Backend model complete. | Surface retired/superseded states in public UI and maintain handle continuity rules (Phase 5). |
| PIO-028 | Public UI layout parity | `/exchange` has three-column directory/profile/network layout. | N/A. | Public UI should render the same public-safe PIO language, read-only for non-owners. | Public APIs support all required sections. | `lixedin/ui/src/App.tsx` has directory, profile, trust/network sidebar, action buttons, and owned resource cards. | 🔶 Partial. Public UI now follows the three-panel direction, but Persona Passport and section-specific renderers remain thinner than LENS. | Continue porting read-only Persona Passport and first-class profile section components. |
| PIO-029 | Private management controls | `/exchange` has edit profile modal, publish buttons, governance actions. | LENS-only APIs. | These controls must not appear in public unauthenticated rendering. | Public owner routes scoped to claimed account only. | Public `/me` owner page allows scoped owner profile edits, separate from LENS publish/governance controls. | ✅ Boundary maintained. Publish/unpublish/governance remain LENS-only; public owner edits are scoped to claimed accounts. | Keep LENS tenant governance and public account ownership controls clearly separated. |
| PIO-030 | API contract pairing | `/exchange` and public UI define separate local TypeScript shapes. | Types scattered between UI, LENS services, and LixedIn server. | A portable contract spec should define `PioPublicDocument`, `PioSection`, `PioAffiliation`, `PioAttestation`, `PioNetworkContext`, `PioVersion`. | Public server types in `lixedin/server/src/types/index.ts`; UI types in `lixedin/ui/src/api.ts`. Both define `PioPublicDocument` and supporting types. | UI types in `api.ts` match server types structurally. | 🔶 Partial. Both sides have types. No shared fixture or reconciliation test to prevent drift. | Keep separate private/public DTOs; add reconciliation fixtures against common spec (Phase 3). |

---

## Client ↔ Server Route Reconciliation (LENS Internal)

This section documents the current pairing between `ExchangePage.tsx` API calls and `server/src/routes/lix.routes.ts` routes.

| Client call | Server route | Status |
|---|---|---|
| `GET /lix/profile` | `GET /lix/profile` | ✅ Match |
| `PUT /lix/profile` | `PUT /lix/profile` | ✅ Match |
| `POST /lix/profile/publish` | `POST /lix/profile/publish` | ✅ Match |
| `POST /lix/profile/unpublish` | `POST /lix/profile/unpublish` | ✅ Match |
| `GET /lix/vault` | `GET /lix/vault` | ✅ Match |
| `GET /lix/directory` | `GET /lix/directory` | ✅ Match |
| `GET /lix/personas` | `GET /lix/personas` | ✅ Match |
| `POST /lix/personas/:id/publish` | `POST /lix/personas/:personaId/publish` | ✅ Match |
| `POST /lix/personas/:id/unpublish` | `POST /lix/personas/:personaId/unpublish` | ✅ Match |
| `GET /lix/org/:orgId/profile` | `GET /lix/org/:orgId/profile` | ✅ Match |
| `POST /lix/education` | `POST /lix/education` | ✅ Match |
| `DELETE /lix/education/:id` | `DELETE /lix/education/:id` | ✅ Match |
| `POST /lix/certifications` | `POST /lix/certifications` | ✅ Match |
| `DELETE /lix/certifications/:id` | `DELETE /lix/certifications/:id` | ✅ Match |
| `POST /lix/projects` | `POST /lix/projects` | ✅ Match |
| `DELETE /lix/projects/:id` | `DELETE /lix/projects/:id` | ✅ Match |
| `POST /lix/languages` | `POST /lix/languages` | ✅ Match |
| `DELETE /lix/languages/:id` | `DELETE /lix/languages/:id` | ✅ Match |
| `POST /lix/online-profiles` | `POST /lix/online-profiles` | ✅ Match |
| `DELETE /lix/online-profiles/:id` | `DELETE /lix/online-profiles/:id` | ✅ Match |
| `GET /intelligence-exchange/profiles` | `GET /intelligence-exchange/profiles` | ✅ Match |
| `POST /intelligence-exchange/connections` | `POST /intelligence-exchange/connections` (`{targetProfileId, trustScope}` matches) | ✅ Match |
| `POST /lix/employment` | `POST /lix/employment` | ✅ Match |
| `DELETE /lix/employment/:id` | `DELETE /lix/employment/:id` | ✅ Match |
| `POST /lix/skills` | `POST /lix/skills` | ✅ Match |
| `DELETE /lix/skills/:id` | `DELETE /lix/skills/:id` | ✅ Match |

---

## Recommended Paired Contract Spec

Create a written contract spec, plus separately implemented private and public DTOs. Do not make LENS and the public server depend on the same runtime code package.

Both sides should independently implement this shape:

```typescript
export interface PioPublicDocument {
  schemaVersion: string;
  pioDid: string;
  subjectType: 'HUMAN' | 'PERSONA' | 'COMPANY' | 'PROJECT' | 'NEWSLETTER' | 'EVENT' | 'JOB';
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
```

Minimum supporting types:

| Type | Purpose |
|---|---|
| `PioHeader` | Identity card fields used by both `/exchange` preview and public profile pages. |
| `PioSection` | Canonical public-safe section payloads for education, skills, employment, projects, etc. |
| `PioAffiliation` | Tenant/employer continuity, active or historical, with issuer and revocation state. |
| `PioAttestation` | Employer, tenant, skill, credential, or DLT-backed claims. |
| `PioOwnedResource` | Company/project/newsletter/job/Persona resources owned by the PIO. |
| `PioTrustEnvelope` | Trust badges, verification anchors, DLT hashes, risk/audit summaries. |
| `PioNetworkContext` | 1st/2nd/3rd layer label, reason, mutuals, tenant bridge, and allowed actions. |
| `PioVersion` | Package ID, issuedAt, sourceTenantDid, previous version, superseded/revoked state. |

---

## Public UI Replica Requirements

The public UI should replicate the LENS `/exchange` PIO read experience, not the private management controls.

| LENS `/exchange` pattern | Public LixedIn UI replica | Status |
|---|---|---|
| Left directory | Public directory with filters for Humans, Personas, Companies, Projects, Newsletters, Jobs, plus 1st/2nd/3rd layer. | 🔶 Directory and type filter present; network context is strongest on profile fetches and still lighter in search cards. |
| Center profile hero | Same PIO identity header, trust badge, handle, headline, tenant affiliation, public-safe summary. | 🔶 Present; thinner than LENS hero. |
| Human profile body | Section order: About, Experience, Education, Skills, Certifications, Projects, Publications, Recommendations, Languages, Honors. | 🔶 Generic section renderer works; no first-class per-section components. |
| Persona Passport body | Same read-only sections: Workforce Identity, Control Boundary, Capabilities, Governance, Trust, Audit, Safety Guarantees. | ❌ Not built in public UI. |
| Owned assets section | Same cards, public-facing: owner relation, safety label, public resource link. | 🔶 Owned resource cards render; owner/resource graph affordances can be richer. |
| Right network panel | Trust/network panel showing layer, reason, mutuals, tenant bridge, public URL, proof, anchors, allowed actions. | 🔶 Trust/network panel is present with relationship actions; proof/version depth can be expanded. |
| Edit modal | Not replicated publicly. Remains LENS-only. | ✅ Correct — not present. |
| Publish/unpublish buttons | Not replicated publicly. Remains LENS-only. | ✅ Correct — not present. |

---

## Networking Layer UI Contract

| Layer | Meaning | UI label | Allowed public actions |
|---|---|---|---|
| 1st layer | Direct connection, same tenant trusted context, or accepted connection. | `1st Layer` with reason such as `Direct connection` or `Same tenant`. | Message, endorse/recommend where allowed, view full public-safe PIO. |
| 2nd layer | Reachable through a mutual profile, shared tenant affiliation, shared Persona, or verified tenant bridge. | `2nd Layer` with path such as `via Acme Tenant` or `3 mutual connections`. | Connect, request intro, follow, view trust path. |
| 3rd layer | Open Exchange discovery with no direct trusted path. | `3rd Layer` or `Open Exchange`. | Follow, connect request, inspect public proof. |

---

## Development Checklist

Every `/exchange` feature must answer these before merge:

1. Is the field private tenant data or portable public PIO data?
2. If portable, what is the private DTO path and what is the public DTO path?
3. Which LENS service populates it?
4. Which projection rule includes or redacts it?
5. Which signed package event carries it?
6. Which public Exchange model stores it?
7. Which public route returns it?
8. Which public UI component renders it?
9. How is it versioned, superseded, or revoked?
10. What network layer controls visibility and actions?

---

## Current Roadmap (Prioritised)

| Priority | Action | Anchor | Phase |
|---|---|---|---|
| 1 | Completed authenticated messaging UI. | PIO-023 / S3 | Public UI |
| 2 | Completed public feeds and owner text post management. | PIO-024 / S4 | Public UI |
| 3 | Add shared reconciliation fixtures for public PIO documents while keeping private/public DTO implementations separate. | PIO-030 / S5 | Contract hardening |
| 4 | Continue enriching network context in public search cards, not only profile detail views. | PIO-001 / PIO-019/020 | Graph UX |
| 5 | Decide source of truth for cross-tenant connection graph: public Exchange authoritative with LENS mirror, or dual-store with explicit sync. | PIO-022 | Graph governance |
| 6 | Add richer LENS outbox/publication status beside "View on LixedIn" links. | PIO-004 / PIO-025 | LENS Exchange |
| 7 | Port first-class public section renderers for Experience, Skills, Certifications, Recommendations, and Persona Passport. | PIO-006/008/015/016/028 | Public UI parity |

---

## Current Loose Ends

| Loose end | Why it matters |
|---|---|
| Public UI section rendering is thinner than `/exchange` | Public PIO pages work, but rich Experience, Skills, Recommendations, Certifications, and Persona Passport sections still need first-class components. |
| No paired contract reconciliation test | LENS, public server, and public UI DTOs are aligned by convention; fixtures would keep `PioPublicDocument` stable as the contract evolves. |
| No explicit public PIO version model | Redundancy exists through rows/logs/anchors, but not as a user-visible portable document timeline. |
| Search cards have lighter network context than profile views | Optional viewer auth enables network context on profile fetches; search results should carry the same relationship clarity where feasible. |
| Tenant affiliation continuity can be richer | PIO portability across employers benefits from first-class active/historical affiliation semantics and trust paths. |
| LENS `/exchange` publication status is thin | Users can reach the canonical public URL, but pending/sent/failed outbox state should be visible beside it. |
