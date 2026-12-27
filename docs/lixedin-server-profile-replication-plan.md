# LixedIn Server Profile Replication Plan

**Date:** 2026-07-20  
**Scope:** Replicate the rich LENS `/exchange` profile model into the standalone LixedIn server profile contract.  
**Source of truth:** LENS UI and server APIs, especially `client/src/pages/ExchangePage.tsx`, `server/src/routes/lix.routes.ts`, and `server/src/services/lix-profile.service.ts`.  
**Target:** LixedIn standalone server and public profile API under `lixedin/server`.

## 0. Product Boundary

LixedIn is the public profile and public exchange. The LIX page inside LENS is the private authoring, governance, and publishing cockpit.

The intended flow is:

```text
LENS LIX page
  - owner edits profile
  - owner/admin controls visibility
  - LENS redacts private fields
  - LENS signs public package
        |
        v
LixedIn server
  - verifies publisher signature
  - stores public-safe profile projection
  - exposes public profile and claims APIs
        |
        v
LixedIn UI
  - renders the public profile
  - maintains public owner-controlled profile sections
  - never calls LENS-private profile APIs directly
```

LixedIn must not become a second private tenant editor for LENS-owned identities. It should render and index what the LENS LIX page publishes, allow the owner to maintain public-safe self-managed sections, and then sync those edits back to the canonical PIO in LENS through a signed server-to-server callback. Tenant link/delink, employer-issued employment, and credential governance stay in LENS.

## 0.1 Portable Identity Object Invariants

The core object is the Portable Identity Object, or PIO.

PIO rules:

- A PIO is created privately inside LENS.
- A PIO becomes public only when published from the LENS LIX page.
- The public LixedIn profile is a projection of the PIO, not a separate identity.
- Public exchange edits must sync back into the PIO before they are considered canonical.
- The PIO can be linked to a tenant when employment or membership begins.
- The PIO can be delinked from a tenant when employment or membership ends.
- Tenant movement must preserve identity continuity: the same PIO DID keeps its public history, while affiliations move from active to historical/alumni.
- LixedIn stores only public-safe projection data and public verification state. It does not store tenant-private profile data.

Employment movement should therefore be modeled as a lifecycle event:

```text
Private PIO exists in LENS
  -> published to LixedIn
  -> linked to Tenant A through employment credential
  -> delinked from Tenant A through departure attestation
  -> retained as Tenant A alumni affiliation
  -> linked to Tenant B through new employment credential
  -> public LixedIn profile shows current Tenant B plus historical Tenant A
```

This is the architectural difference between LixedIn and an ordinary profile page. LixedIn is the public continuity layer for the PIO as it moves across tenants.

## 1. Executive Assessment

The current public LixedIn page is visually thin because the standalone server is not carrying the same public-safe profile surface already implemented in the LENS LIX page. This is not primarily a styling problem. The public API receives and serves a reduced section document, and live published profiles can be stale after LENS-side profile updates.

The correct architecture is to make LENS remain the private system of record, project a complete public-safe profile package when the user publishes from the LIX page, and have the LixedIn server persist and expose that package without losing section fidelity.

The exchange also needs a reverse sync path for owner-controlled public edits. Public edits must not fork the identity. LixedIn stores the immediate public change, sends a signed `PUBLIC_EXCHANGE_PROFILE_EDIT` callback to LENS by PIO DID and exchange handle, LENS updates the canonical PIO tables, and the normal LixedIn publication outbox republishes the canonical projection.

## 2. Verified Facts

- The reference folder exists at `Referrence/Linkedin Profile`.
- The folder contains 49 PNG screenshots.
- The useful LinkedIn profile references show the expected profile surface: identity hero, analytics, resources, about, services, activity, experience, education, projects, skills, recommendations, publications, interests, network pages, jobs, messaging, notifications, ads, and settings.
- Several screenshots in the folder are unrelated GDP or analysis captures and must not drive the profile contract.
- The LENS client page already defines the rich profile shape in `client/src/pages/ExchangePage.tsx`.
- The LENS server already exposes authenticated `/lix` APIs for profile, avatar, directory, personas, employment, skills, education, certifications, projects, languages, online profiles, vault, connections, org pages, alumni, posts, and talent graph.
- The LENS server already has `attachEmployment` and `detachEmployment` flows for linking and delinking a PIO to a tenant.
- `attachEmployment` issues an employment credential, creates or updates a current employment record, connects current colleagues, and enqueues a LixedIn update if the profile is published.
- `detachEmployment` issues a departure attestation, moves the employment record to alumni, creates or updates alumni membership, connects alumni, and enqueues a LixedIn update if the profile is published.
- The LENS projection service already builds a public payload for core sections: experience, education, skills, certifications, projects, publications, volunteering, honors, languages, and recommendations.
- The LixedIn server already has a generic `ProfileSection` model and a public `PioPublicDocument` contract.
- The LixedIn ingest service already upserts sections and then syncs legacy sections into `ProfessionalClaim` rows.
- The public UI has a `getProfileClaims` API helper, but the app does not render public claims today.

## 3. Reference Screenshot Audit

The screenshot folder should be treated as a mixed reference set, not a clean single-flow design spec.

| Contact sheet range | Content found | Contract relevance |
| --- | --- | --- |
| 01 | LinkedIn home feed, left identity rail, post composer, feed card, news rail | Useful for future activity/feed surface, not profile MVP |
| 02-06 | Profile header, banner, avatar, name, headline, location, analytics, resources, about, services, right rail | Primary profile reference |
| 07-15 | Activity, experience, education, projects, skills, recommendations, publications, interests | Primary profile body reference |
| 16, 28-33 | Network, followers, groups, events, pages, newsletters | Secondary graph/navigation reference |
| 17, 34, 41-42 | Jobs, job tracker, posted jobs, next great hire | Secondary hiring/reference surface |
| 18-21, 35-38 | Messaging, notifications, apps, account menu | Secondary logged-in shell reference |
| 22, 43 | LinkedIn Ads campaign manager | Out of scope for server-side profile replication |
| 23-26 | Existing LENS/LixedIn prototypes | Useful for local product continuity |
| 27 | LENS login | Out of scope |
| 39 | LinkedIn settings | Secondary account settings reference |
| 40 | LinkedIn activity page | Useful for public activity section later |
| 44-49 | GDP charts and analysis tables | Out of scope |

## 4. Existing LENS Profile Model To Replicate

The LENS client already models these human profile areas:

- Header: display name, headline, location, pronouns, profile language, trust score, verification status, safe exchange mode, connection status, network count, public URL, LixedIn public URL.
- Identity and media: avatar upload/delete, profile banner/public avatar target.
- About and openness: about, open to work, open to services, open to hiring.
- Services.
- Experience.
- Education.
- Licences and certifications.
- Verified skills.
- IT skills.
- Projects.
- Publications.
- Recommendations.
- Volunteer experience.
- Honors and awards.
- Languages.
- Presentations.
- Patents.
- Work samples.
- Online profiles.
- Career preferences.

The LENS edit modal currently supports direct editing for:

- Basic profile information and avatar.
- Employment.
- Education.
- Certifications.
- Skills.
- Projects.
- Languages.
- Online profiles.

Volunteer and honors editing are present as UI placeholders. The read model already includes them.

## 5. Current LixedIn Server Contract

The standalone server exposes public profiles as `PioPublicDocument`:

- `header`: display name, headline, summary, location, profile language, public URL, avatar, banner, current organization, trust score, verification status.
- `affiliations`: generated mostly from experience sections.
- `sections`: generic typed section records with `sectionType`, order, visibility, and JSON data.
- `ownedResources`: resources connected through ownership relations.
- `attestations` and `trust`: trust badges and DLT anchors.
- `network`: first, second, or third layer context and allowed actions.
- `version`: publication package lineage.

The server schema supports a useful base set of `SectionType` values:

- Universal: `ABOUT`, `SERVICES`, `FEATURED`, `ACTIVITY_SUMMARY`.
- Human: `EXPERIENCE`, `EDUCATION`, `SKILLS`, `PROJECTS`, `PUBLICATIONS`, `RECOMMENDATIONS`, `VOLUNTEERING`, `HONORS`, `LANGUAGES`, `INTERESTS`.
- Persona: `CAPABILITIES`, `GOVERNANCE_SUMMARY`, `AUTONOMY_BOUNDARY`, `TRUST_METRICS`, `CERTIFICATIONS`, `AUDIT_HISTORY`.

The current section enum does not fully represent the LENS rich profile surface. Missing or ambiguous public sections include:

- `IT_SKILLS`
- `PRESENTATIONS`
- `PATENTS`
- `WORK_SAMPLES`
- `ONLINE_PROFILES`
- `CAREER_PROFILE`
- Human `CERTIFICATIONS` should be explicitly treated as human-compatible even though the schema comment places it under persona-only.

## 6. Gap Analysis

### Gap 1: Public profile payload is incomplete

`server/src/services/lixedin-projection.service.ts` includes many LENS relations but only projects a subset. The standalone server cannot render what it never receives.

Required change:

- Extend the human public payload projection to emit every public-safe section already shown by the LENS profile read model.
- Keep private sections omitted: salary, personal detail, diversity data, resumes, private contact information, tenant-internal evidence, and raw vault credentials.

### Gap 2: LixedIn server section vocabulary is behind the LENS profile model

The generic `ProfileSection` model is suitable, but its Prisma enum must accept the missing LENS section types.

Required change:

- Add explicit section enum values for all public-safe LENS sections.
- Add TypeScript section payload types so controllers and tests stop relying on untyped JSON shapes.

### Gap 3: Already-published profiles can be stale

The live reviewer profile demonstrates this: LENS has an employment record and the projection can produce an experience section, but the public LixedIn profile served an empty `sections` array.

Required change:

- Add a reconciliation job or admin command that republishes every `publishedToExchange` human and persona profile from LENS into the standalone LixedIn server.
- Run it after adding section support.
- Add outbox coverage for baseline/seed profile mutations that happen after initial publish.

### Gap 4: Claims exist server-side but are not visible

The LixedIn server syncs legacy sections into `ProfessionalClaim`, and the public API exposes `/api/public/profiles/:handle/claims`. The public UI helper exists, but the profile app does not render claims.

Required change:

- Keep server claims as the canonical evidence-ready layer.
- Require each projected section item to generate a stable claim key.
- Expose claims alongside the profile document or require the public UI to fetch them consistently.

### Gap 5: Public UI cannot look rich without server counts and side-rail aggregates

The reference screenshots rely on metrics and rails: analytics, resources, viewed-by, suggestions, profile language, public URL, activity, and network counts.

Required change:

- Add public-safe aggregate fields to the profile document or dedicated endpoints:
  - follower count
  - connection count
  - section counts
  - activity count
  - resource count
  - published asset count
  - last published/verified timestamp

### Gap 6: Tenant link/delink is not first-class in the public contract

The current public document derives `affiliations` mostly from `EXPERIENCE` section JSON. That is useful for display, but it is not disciplined enough for PIO portability because tenant attachment is a lifecycle state with credentials, attestations, active/historical status, and alumni continuity.

Required change:

- Treat tenant affiliation as a first-class public read concept.
- Preserve active employment, ended employment, alumni membership, issuer DID, tenant DID, credential reference, start date, end date, and departure attestation summary where public.
- Ensure the public profile keeps the same PIO DID across tenant movement.
- Ensure delinking a tenant never unpublishes or duplicates the PIO unless the owner explicitly unpublishes the PIO.

## 7. Target Server Contract

The LixedIn public profile API should serve one complete public document that can render the profile page without LENS-private calls:

```ts
interface LixedInPublicProfileDocument {
  schemaVersion: '1.1';
  pioDid: string;
  subjectType: 'HUMAN' | 'PERSONA';
  handle: string;
  header: PioHeader;
  openTo: {
    work: boolean;
    hire: boolean;
    services: boolean;
    projects: boolean;
  };
  metrics: {
    followers: number;
    connections: number;
    profileViews?: number;
    searchAppearances?: number;
    postImpressions?: number;
  };
  tenantLinks: Array<{
    tenantDid: string;
    tenantName: string;
    status: 'ACTIVE' | 'HISTORICAL' | 'ALUMNI' | 'REVOKED';
    role?: string;
    source: 'EMPLOYMENT_CREDENTIAL' | 'DEPARTURE_ATTESTATION' | 'SELF_DECLARED';
    startedAt?: string;
    endedAt?: string;
    credentialRef?: string;
  }>;
  sections: PublicProfileSection[];
  claims: PublicProfessionalClaimSummary[];
  affiliations: PioAffiliation[];
  ownedResources: PioOwnedResource[];
  trust: PioTrustEnvelope;
  network?: PioNetworkContext;
  version: PioVersion;
}
```

The `sections` array remains the main rendering contract. The server should not introduce a separate table for each profile section unless a section needs first-class querying. JSON sections are acceptable for public display, provided the JSON shapes are typed, validated, and covered by contract fixtures.

Tenant links are the exception: LixedIn should expose them as structured affiliation state, even if they are also displayed inside the `EXPERIENCE` section.

## 8. Section Replication Matrix

| LENS UI section | LENS source relation | LENS projection status | LixedIn server status | Required server action |
| --- | --- | --- | --- | --- |
| About | `ProfessionalIdentityObject.about` | Header summary only | Header summary only | Also emit `ABOUT` section for body parity |
| Services | `services` | Missing | Enum exists | Project and render `SERVICES` |
| Experience | `employment` | Implemented | Enum exists | Preserve full fields and republish stale profiles |
| Education | `education` | Implemented | Enum exists | Preserve full fields and skill tags |
| Certifications | `certifications` | Implemented | Enum exists but comment is persona-only | Treat as human-compatible and add tests |
| Skills | `skills` | Implemented | Enum exists | Preserve verification tier and evidence count |
| IT Skills | `itSkills` | Missing | Missing enum | Add enum, projection, claim mapping |
| Projects | `projects` | Implemented | Enum exists | Preserve client, org, dates, URL, skills |
| Publications | `publications` | Implemented | Enum exists | Preserve co-authors and URL |
| Recommendations | `recommendations` | Implemented | Enum not mapped to claims | Add claim mapping and stable legacy key |
| Volunteering | `volunteerExperience` | Implemented | Enum exists | Preserve cause and dates |
| Honors | `honorsAndAwards` | Implemented | Enum exists | Preserve issuer and date |
| Languages | `languages` | Implemented | Enum exists | Preserve read/write/speak where public |
| Presentations | `presentations` | Missing | Missing enum | Add enum, projection, claim mapping |
| Patents | `patents` | Missing | Missing enum | Add enum, projection, claim mapping |
| Work Samples | `workSamples` | Missing | Missing enum | Add enum, projection, claim mapping |
| Online Profiles | `onlineProfiles` | Missing | Missing enum | Add enum, projection, claim mapping |
| Career Preferences | `careerProfile` | Intentionally private/missing | Missing enum | Only publish public-safe subset if explicitly approved |

## 9. Implementation Plan

### Phase 0: Contract Freeze

Owner: server architect  
Outcome: no ambiguous JSON payloads.

1. Define `PublicProfileSectionType` constants shared by LENS projection and LixedIn server.
2. Define typed payload interfaces for every supported public section.
3. Add JSON validation at LixedIn ingest boundary.
4. Keep `PioPublicDocument.schemaVersion` at `1.0` only if the response shape remains backward compatible; otherwise introduce `1.1`.
5. Define PIO lifecycle event semantics for publish, update, unpublish, tenant link, tenant delink, and alumni transition.

Acceptance criteria:

- A fixture package can express the full LENS profile shown in `ExchangePage`.
- Invalid section payloads fail ingest with a clear 400-level response.
- A fixture package can express one active tenant link and one historical/alumni tenant link for the same PIO DID.

### Phase 1: Complete LENS Projection

Owner: LENS server  
Outcome: public package contains all public-safe profile sections.

1. Extend `buildHumanPayload` to emit `ABOUT`, `SERVICES`, `IT_SKILLS`, `PRESENTATIONS`, `PATENTS`, `WORK_SAMPLES`, and `ONLINE_PROFILES`.
2. Preserve richer fields for existing sections: education skills, project client/org/date fields, publication co-authors, language capabilities, certification expiry and credential URL.
3. Add deterministic `sourceId` or `legacyKey` per section item so LixedIn claims do not churn on every publish.
4. Keep salary, personal detail, diversity data, resumes, contact data, raw credential data, and tenant-private evidence out of the payload.

Acceptance criteria:

- Projection unit tests assert the full section matrix.
- A reviewer profile with one employment record produces a public `EXPERIENCE` section.
- A rich seed profile produces at least 12 public sections.

### Phase 2: Extend LixedIn Server Schema And Ingest

Owner: LixedIn server  
Outcome: no projected section is dropped or coerced incorrectly.

1. Add missing Prisma `SectionType` enum values.
2. Add a migration for the enum changes.
3. Update `federation.service.ts` section-to-claim mapping for all new sections.
4. Update `publication.service.ts` tests to cover full human profile ingest.
5. Ensure ingest replaces removed sections while preserving claims and evidence history where stable keys match.
6. Persist tenant link state from employment credentials and departure attestations as structured public affiliations.

Acceptance criteria:

- Ingesting the rich fixture creates a public profile with every expected section.
- `/api/public/profiles/:handle` returns the complete ordered section array.
- `/api/public/profiles/:handle/claims` returns public claims generated from the same section items.
- `/api/public/profiles/:handle` returns current and historical tenant affiliations for a moved PIO.

### Phase 3: Reconciliation And Backfill

Owner: platform runtime  
Outcome: existing deployed profiles stop looking empty.

1. Add a LENS command/job to enqueue `HUMAN_PROFILE_UPDATE` for every `publishedToExchange = true` profile.
2. Add the same for published personas.
3. Drain the outbox against local LixedIn containers.
4. Report counts: profiles scanned, packages sent, successful ingests, failed ingests, section counts before and after.
5. Include tenant link/delink state in the reconciliation report: active affiliations, alumni affiliations, and profiles with no current tenant.

Acceptance criteria:

- The reviewer profile has an `EXPERIENCE` section in LixedIn after reconciliation.
- Claims are nonzero for profiles with sections.
- The public page no longer renders as a hollow shell when LENS has source data.
- A PIO with an ended employment record shows that tenant as historical/alumni instead of disappearing or becoming a separate identity.

### Phase 4: Public Profile API Read Model

Owner: LixedIn server  
Outcome: the UI can render a LinkedIn-grade profile without extra private calls.

1. Extend `PioDocumentService.toDocument` to include public-safe metrics and open-to flags.
2. Include section count and claim count.
3. Optionally embed public claim summaries in the profile document, or document that clients must call the claims endpoint.
4. Add response fixtures for human and persona profiles.

Acceptance criteria:

- API contract snapshot includes header, open-to flags, metrics, sections, claims, affiliations, owned resources, trust, network, and version.
- Empty sections are intentional only when the LENS source profile is actually empty.

### Phase 5: UI Replication Support

Owner: LixedIn UI, backed by server contract  
Outcome: public UI can replicate LENS profile richness.

1. Render the section matrix in the same order as LENS.
2. Fetch and render public claims/evidence.
3. Add profile rail aggregates: profile language, public URL, resources, viewed-by/follow suggestions later.
4. Add screenshot regression checks against the reference profile sequence.

Acceptance criteria:

- Public profile has hero, about, services, experience, education, certifications, skills, projects, recommendations, publications, languages, and trust rails when data exists.
- The screenshot no longer resembles a placeholder profile.

## 10. Server Work Breakdown

| Work item | Files | Risk | Notes |
| --- | --- | --- | --- |
| Shared section constants/types | `server/src/services/lixedin-projection.service.ts`, `lixedin/server/src/types` | Medium | Prefer generated/shared package later; duplicate carefully for now if needed |
| Prisma enum migration | `lixedin/server/prisma/schema.prisma` | Medium | Requires DB migration and regenerated Prisma client |
| Projection completion | `server/src/services/lixedin-projection.service.ts` | Medium | Main source of current profile thinness |
| Ingest validation | `lixedin/server/src/services/publication.service.ts` | Medium | Validate at boundary, not deep in render path |
| Claim mapping | `lixedin/server/src/services/federation.service.ts` | Medium | Required for evidence-ready public profile |
| Public document read model | `lixedin/server/src/services/pio-document.service.ts` | Low | Mostly composition and ordering |
| Reconciliation job | `server/src/services/lixedin-outbox.service.ts` or a one-off script | High | Prevents stale deployed profiles |
| Public edit reverse sync | `lixedin/server/src/services/lens-public-sync.service.ts`, `server/src/services/lixedin-public-sync.service.ts` | High | Prevents public exchange maintenance from creating a second source of truth |
| Contract tests | LENS projection tests and LixedIn publication/public tests | High value | Locks the replication contract |

## 11. Definition Of Done

The server-side profile replication is done when:

1. LENS can publish a full public-safe human profile package containing every supported section from the LENS client read model.
2. LixedIn ingest stores every section without enum or validation loss.
3. Public profile API returns complete ordered sections and public claims.
4. A reconciliation command repopulates already-published profiles.
5. Public exchange edits to owner-controlled sections sync back to LENS and republish through the canonical outbox.
6. The reviewer profile used in the screenshot returns nonempty sections when source data exists in LENS.
7. Tests cover projection, ingest, public document composition, claims sync, stale-profile reconciliation, and reverse public edit sync.

## 12. Immediate Next Slice

The next engineering slice should be intentionally narrow:

1. Add missing LixedIn `SectionType` enum values.
2. Extend LENS `buildHumanPayload` for `ABOUT`, `SERVICES`, `IT_SKILLS`, `PRESENTATIONS`, `PATENTS`, `WORK_SAMPLES`, and `ONLINE_PROFILES`.
3. Extend federation claim mapping for the same section types.
4. Add one rich human fixture test.
5. Add one reconciliation command and run it locally.
6. Add one PIO movement fixture: private PIO published to public, linked to Tenant A, delinked to alumni, then linked to Tenant B.
7. Add signed reverse sync for public profile maintenance: header/about, education, certifications, projects, languages, online profiles, services, work samples, and IT skills.

This slice directly addresses the reported screenshot problem because it moves source data from the already-developed LENS profile into the standalone LixedIn server contract.
