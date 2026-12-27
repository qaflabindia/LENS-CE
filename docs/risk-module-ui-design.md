# Risk Module — Client UI Design

**Companion to:** `docs/risk-module-lens-adaptation.md` (server module, delivered P0–P6) and `docs/BRAND_STYLE.md` (canonical brand/UX rules).
**Reference IA:** the Keystone prototype tsx (Overview / Frameworks / Controls / Evidence / Findings / Audit room). The prototype contributes **information architecture and cross-linking only** — its visual layer violates the brand guide and is fully remapped here (§3).

---

## 1. Placement and access

### 1a. Navigation

One new sidebar item, feature-flag- and role-gated:

| Label | Path | Surface | Visible to |
|---|---|---|---|
| **Risk** | `/risk` | `risk` | Admin, Reviewer |

Integration points (exact seams, both existing):

- `client/src/lib/roleAccess.ts` — add `'risk'` to `AppSurface`, `ROLE_ACCESS.risk = ['ADMIN', 'REVIEWER']`.
- `client/src/components/layout/Layout.tsx` — one entry in `baseItems`: `{ icon: ShieldAlert, label: 'Risk', path: '/risk', surface: 'risk' }`, placed after Audit Queue.
- **Flag gate:** the item renders only when the Hub has `settings.risk.enabled` — nav items today are role-gated only, so the Hub-settings check is a small addition to the nav builder (the API already 403s without the flag; the nav must not advertise a dead door).

Sovereign Admin reaches Risk through Hub governance as with other Hub surfaces; the Receiver (CLIENT) role never sees the Risk item (§4c).

### 1b. Route structure

`/risk` renders a tabbed section (same pattern as Command Center):

```
/risk                → Risk Dashboard (default tab)
/risk/frameworks     → Frameworks (+ /risk/frameworks/:id detail)
/risk/controls       → Controls (+ /risk/controls/:id detail)
/risk/evidence       → Evidence
/risk/findings       → Findings (+ /risk/findings/:id detail)
/risk/register       → Risk Register (+ /risk/register/:id detail)
/risk/engagements    → Engagement Room (+ /risk/engagements/:id)
```

## 2. Vocabulary (brand-mandated renames from the prototype)

| Prototype says | LENS says | Why |
|---|---|---|
| Overview | **Risk Dashboard** | Dashboard is not renamed; "Risk Dashboard" disambiguates from `/dashboard` |
| Audit room | **Engagement Room** | "Audit Queue" is the internal Reviewer queue — the external surface must not collide |
| tasks (remediation items) | **Missions** | Mission is canonical; "Task" is forbidden |
| assignee / worker | **Owner** (controls, evidence, risks) / **Doer** (Mission context) | brand concept map |
| "Add a framework pack" | **Deploy Pack** | activation verb is Deploy |
| auditor (seat label) | **Examiner seat** — copy may say "Auditor" or "Regulator" per engagement | one Receiver-bound seat serves audit firms and regulators alike |
| org / tenant footer | **Hub** | brand concept map |

## 3. Visual remap (prototype → LENS tokens)

Nothing visual is lifted from the prototype. Every element re-renders in the LENS design system, dark `#030612` default:

| Prototype element | LENS treatment |
|---|---|
| `bg-stone-100` page, white cards | page background token; cards = `glass-card p-8` (tinted: `bg-primary/5 border-primary/20`) |
| teal accent (`teal-600`) | `text-primary` / `bg-primary/10` / `border-primary/30` (cyan `#00e1ff` via tokens — never hex) |
| `rounded-lg` cards, `rounded-full` filter pills | `glass-card` / `theme-panel rounded-2xl`; buttons and pills `rounded-xl` |
| `Stamp` status chips (teal/amber/red/emerald) | token chips — Operating `text-success bg-success/10 border-success/30`; Needs evidence `text-warning bg-warning/10 border-warning/30`; Failing `text-danger bg-danger/10 border-danger/30`; Not implemented `text-text-muted bg-surface border-white/10` |
| `Bar` progress (teal) | `bg-primary` fill on `bg-surface` track; complete = `bg-success` |
| `SectionTitle` (uppercase tracking-widest) | micro label: `text-[10px] font-black uppercase tracking-[0.24em] text-slate-500` |
| headings (`font-bold tracking-tight`) | `font-outfit` headings, `text-2xl font-black` page titles |
| sidebar item `font-medium` | `font-semibold text-sm` (brand rule) |
| `Mono` ids | keep `font-mono text-xs`, `text-text-muted` |
| — (absent in prototype) | **Ledger-verified stamp**: `text-primary bg-primary/10 border-primary/30` with anchor glyph; `PENDING` variant in warning tones; tooltip carries the `dltTxId` |

## 4. The three experiences

### 4a. Admin — the compliance lead (full surface)

Everything in §5, all mutations: Deploy Pack, confirm/reject mappings, Initialize Finding, dispatch remediation Missions, Initialize Risk, assess, accept (waiver modal above appetite), Initialize Engagement, issue requests.

### 4b. Reviewer — the controller/verifier (verification-centric)

Same tabs, read-oriented, plus their two live duties:

- **Verifier queue on the Risk Dashboard**: findings in `VERIFICATION` where the signed-in user is the verifier, surfaced as "Awaiting your verification" with the **Verify & Close** action (server enforces verifier ≠ owner; the button renders only for the verifier and only when `closureReady`).
- Remediation and PBC fulfilment Missions they review arrive in the existing **Audit Queue** automatically (`reviewerId` is set by the module) — no new queue; the Risk section deep-links into it.
- Mutations reserved to Admin (deploy, accept, initialize) render as read-only state, not disabled buttons.

### 4c. Receiver seat — the regulator / external auditor (engagement-scoped)

No Risk menu. The bound Receiver's portal shows an **Engagement Room card** when `GET /api/grc/auditor/engagements/:id` admits them, opening a scoped workspace:

- Engagement header (name, firm, period, phase chip) + PBC counts by projected state.
- Request list with state chips; expanding a request shows submitted evidence with **name, source, freshness, `artifactHash`, and the Ledger-verified stamp** — acceptance happens against tamper-evident artifacts, which is the differentiator made visible.
- Actions: **Accept** / **Request changes** (note mandatory — mirrors the API contract).
- Everything read-only beyond their requests; access expires with the engagement (server-enforced, and the UI shows the expiry date in the header).

**Controllers (control owners) need no Risk menu at all** — that is the design: refresh, remediation, and PBC work arrives as Missions in My Mission via dispatch. The one addition: Mission detail gets an **Attach evidence** action (modal → `POST /api/grc/evidence`) when the Mission is a `GrcDispatch` subject, so an owner completes the loop without leaving their queue.

## 5. Screens (prototype IA, adapted)

1. **Risk Dashboard** — headline is **the weakest framework** ("ISO 27001 — 71/93 covered"), never a cross-framework sum (review §5.3). Tiles: Controls operating x/y · Evidence needing refresh · Open findings · Requests to action · **Risks above appetite** (new). Needs-attention feed from live data (failing controls, expired evidence, changes-requested requests, findings awaiting the viewer's verification). Per-framework discrete bars: covered / partially covered / gaps.
2. **Frameworks** — active packs with coverage; detail groups coverage by top-level requirement (the tree's parents); requirement rows link to mapped control chips. Deploy Pack lists `GET /api/grc/packs` and runs propose-and-confirm: after import, a banner links to the pending-mappings review (`status=PROPOSED`), each mapping confirmable inline.
3. **Controls** — search + status filter pills; detail = description, owner, mapping chips ("Satisfies requirements in"), evidence list with freshness stamps and anchor stamps, open findings. Linked risks chip row (new — the register linkage the prototype lacks).
4. **Evidence** — freshness filter; rows carry source (`Upload` → "Reference"/"Link"/"Persona-collected" for AGENT), collected date, refresh interval, supported control, anchor stamp. Attach modal: control, name, uri, sha-256, refresh interval.
5. **Findings** — expandable cards; remediation Missions render with their **real Mission status** (read-only — no toggling; the prototype's clickable checkboxes are a demo fiction), progress bar = completed/total. Verifier sees Verify & Close when ready; closed findings show the `FINDING_CLOSED` Ledger-verified stamp.
6. **Risk Register** (net-new — no prototype equivalent) — rows sorted residual-desc: title, category, owner, inherent → residual (with the delta the controls earn), status chip, **Above appetite** badge (`text-danger bg-danger/10 border-danger/30`). Detail: linked control chips with live statuses, assessment history timeline (each entry: scores, method version, assessor, rationale, anchor stamp), Assess drawer (5×5 likelihood/impact picker + rationale), Accept modal — above appetite it demands the waiver justification and states who signs (approver ≠ owner) before enabling.
7. **Engagement Room** (Hub view) — engagement list; detail = header + state counts + request list; issue-request form (title, ref, Doer, due); assignee submit flow picks evidence from the repository.

## 6. Gaps (prototype ↔ LENS reality) and decisions needed

| # | Gap | Disposition |
|---|---|---|
| G1 | **Prototype has no risk register screen** — the section is named Risk yet the prototype is compliance-only | Register screen designed net-new (§5.6); backend P4 already serves it |
| G2 | Prototype visual layer (light, teal, `rounded-lg`, hard-coded colors) violates the brand guide | Fully remapped (§3); IA kept, pixels discarded |
| G3 | "Overall readiness %" sums requirements across frameworks | Dropped per review §5.3 — weakest-framework headline + discrete tiles |
| G4 | Prototype checkboxes toggle remediation items freely, faking the closure rule | Mission status is read-only in Risk; closure is the server-validated verifier action |
| G5 | Nav has no feature-flag mechanism (role-gating only) | Small addition: Hub-settings-aware nav item |
| G6 | ~~API allowed DOER reads while the nav hides the menu~~ | **Resolved** — internal reads now require ADMIN/REVIEWER/SOVEREIGN_ADMIN; evidence attach, request submit, and verifier close stay open to workforce roles (service guards apply) |
| G7 | ~~Regulator could not independently pull receipt chains~~ | **Resolved** — `GET /api/grc/auditor/evidence/:id/receipts`, scoped to evidence on the caller's engagement requests |
| G8 | ~~No object store~~ | **Resolved** — real file upload (client-side sha256, dual-mode GCS/local-disk backend) alongside the existing link+hash option; download resolves through `/api/grc/evidence/:id/download` (internal) and `/api/grc/auditor/evidence/:id/download` (examiner, engagement-scoped) |
| G9 | ~~Prototype request threads (multi-message) vs. backend `lastAuditorNote` (single note)~~ | **Resolved (P3)** — `GrcAuditRequestMessage` is a real, append-only two-way thread on the request (`GET`/`POST /api/grc/requests/:id/messages` internal side, `.../auditor/requests/:id/messages` examiner side), independent of `lastAuditorNote` (unchanged — still the single most-recent "changes requested" reason). Posting is scoped to the fulfilment assignee or a Hub Admin internally, and the bound auditor externally |
| G10 | Prototype "add framework" catalog lists unpublished packs (NIST, PCI…) | List only shipped packs from `/api/grc/packs`; the aspirational catalog is content roadmap, not UI |
| G11 | Activity feed provenance — `AuditLog` lacks `orgId` (review §4 platform question) | v1 feed derives from module data (dispatches, receipts, state changes); platform trail wiring follows the orgId decision |
| G12 | Mobile: prototype's 6-item bottom nav at 10px labels fails accessibility; iOS parity | Responsive web only |

## 7. Build order (client)

| Phase | Ships |
|---|---|
| C1 | Nav surface + flag gate + `/risk` shell with tabs; Risk Dashboard (read-only) |
| C2 | Frameworks + Deploy Pack + mapping review; Controls; Evidence (+ attach modal, Mission deep-link) |
| C3 | Findings + verifier flow; Risk Register (assess/accept with waiver) |
| C4 | Engagement Room (Hub view) + Receiver engagement card + examiner workspace; G6/G7 API adjustments |
