# LENS Brand & Style Guide

The canonical reference for UI language, visual design, and component patterns across every LENS surface. All product copy, components, and new screens must conform to this document.

---

## 1. Core Concept Vocabulary

Every LENS concept has one canonical name. Using a forbidden term in any rendered label, heading, button, placeholder, tooltip, or empty state is a defect.

### Concept map

| LENS term | Real-world equivalent | Forbidden terms |
|---|---|---|
| **Sovereign** | The LENS platform itself | Application, Platform, System, App |
| **Sovereign Admin** | Super Admin / platform-level administrator | Super Admin, Super User, System Admin, Root Admin |
| **Hub** | Tenant / organisation / company | Tenant, Organisation, Company, Client org, Account |
| **Cluster** | Team / department / group within a Hub | Team, Department, Group, Squad |
| **Mission** | Task / work item / assignment | Task, Ticket, Work item, Assignment, Job |
| **Persona** | Agent (AI identity) / user profile | Agent *(in user-facing labels)*, Bot, Worker profile |
| **Doer** | Executor / employee / worker | Executor, Worker, Employee, Assignee |
| **Reviewer** | Approver / QA / quality checker | Approver, QA, Checker |
| **Receiver** | External client / customer receiving deliverables | Client, Customer, Partner, External user |
| **Dashboard** | Dashboard | *(no renaming — stays as Dashboard)* |
| **Audit Queue** | Review queue / approval queue | Review Queue, Approval Queue |
| **Deployed** | Published / live (deployment state) | Published, Live, Active *(as a deployment state)* |
| **Lixedin** | Professional identity & networking section | Exchange, Directory, Network |

> **Dashboard is not renamed.** The `/dashboard` nav item and the `DashboardPage` keep the label "Dashboard". Hub ≠ Dashboard — Hub means tenant/organisation only.

> **Sovereign is the platform brand.** When referring to the LENS application itself, use "Sovereign". "Sovereign Admin" is the role that governs the Sovereign (i.e., manages all Hubs). Within a Hub, the "Admin" manages that Hub only.

### Action verb map

| Action | LENS verb | Forbidden |
|---|---|---|
| Create a Cluster | **Assemble** | Create, Add, New, Form |
| Edit a Cluster | **Calibrate** | Edit, Update, Modify |
| Create a Mission | **Initialize Mission** | Create Task, Add Task |
| Activate a skill/config | **Deploy** | Publish, Go live, Activate |

### Correct vs incorrect examples

```
✓  Hub Governance              ✗  Org Governance / Tenant Governance
✓  Initialize Hub              ✗  Create Organization / New Tenant
✓  Hub Provider API Key        ✗  Tenant Provider API Key
✓  Hub vault                   ✗  tenant vault
✓  Edit Hub Settings           ✗  Edit Tenant Settings
✓  Hub settings updated.       ✗  Tenant settings updated.

✓  Assemble Cluster            ✗  Create Team
✓  Calibrate Cluster           ✗  Edit Team
✓  Cluster Meeting             ✗  Team Meeting
✓  Cluster Huddle              ✗  Team Huddle
✓  Cluster Capacity            ✗  Team Capacity

✓  Mission Board               ✗  Task Board
✓  My Mission                  ✗  My Tasks
✓  Initialize Mission          ✗  Create Task

✓  Persona Hub                 ✗  Agent Hub
✓  AI Persona                  ✗  AI Agent *(in user-facing labels)*

✓  Sovereign Admin             ✗  Super Admin
✓  Hub Governance              ✗  Organizations (tab label)
✓  Sovereign Infrastructure    ✗  tenant infrastructure

✓  Audit Queue                 ✗  Review Queue
✓  Skill Deployed              ✗  Skill Published / Skill Live
✓  Dashboard                   ✓  Dashboard  (no change needed)
```

---

## 2. User Roles

| System role (`role` field) | Display name | Home page title |
|---|---|---|
| `SOVEREIGN_ADMIN` | Sovereign Admin | *(routes directly to Admin — no home page)* |
| `ADMIN` | Admin | Sovereign View |
| `DOER` | Doer | My Mission |
| `REVIEWER` | Reviewer | Audit Queue |
| `CLIENT` | Receiver | Receiver Portal |

Role labels in the UI (sidebar badge, profile chip) use `font-black uppercase tracking-widest text-[10px]`. Never render the raw enum value `SOVEREIGN_ADMIN` — display it as "Sovereign Admin".

---

## 3. Navigation Structure

The sidebar nav is the canonical source of section names. Labels here override any conflicting page-level heading.

| Label | Path | Visible to |
|---|---|---|
| Home | `/` | All |
| Dashboard | `/dashboard` | All |
| Clusters | `/teams` | Admin, Doer, Reviewer, Receiver |
| Audit Queue | `/review-queue` | Admin, Reviewer |
| Command Center | `/command-center` | Admin, Reviewer, Doer |
| Workforce | `/workforce` | Admin, Reviewer, Doer, Receiver |
| Insights | `/insights` | Admin, Doer, Reviewer, Receiver |
| Lixedin | `/exchange` | All |
| Skills Hub | `/skills` | Admin, Reviewer, Doer |
| Tools Hub | `/tools-hub` | Admin, Sovereign Admin |
| Workspace | `/workspace` | All |
| Admin | `/admin` | Admin, Sovereign Admin |

---

## 4. Color Tokens

All colours are consumed via CSS custom properties — never hard-code hex values in component code.

### Dark mode (default)

| Token | CSS variable | Hex | Usage |
|---|---|---|---|
| Background | `--color-background` / `--background` | `#030612` | Page background |
| Background soft | `--color-background-soft` | `#070c1d` | Gradient layer |
| Background deep | `--color-background-deep` | `#01030c` | Deepest layer |
| Surface | `--color-surface` / `--surface` | `#0f172a` | Cards, panels |
| Primary | `--color-primary` / `--primary` | `#00e1ff` (cyan) | Brand accent, CTAs, active states |
| Secondary | `--color-secondary` / `--secondary` | `#8b5cf6` (violet) | Secondary actions, tags |
| Accent | `--color-accent` / `--accent` | `#ec4899` (pink) | Highlights, badges |
| Success | `--color-success` | `#10b981` | Positive states |
| Warning | `--color-warning` | `#ffbb00` | Caution states |
| Danger | `--color-danger` | `#ef4444` | Error/destructive states |
| Info | `--color-info` | `#00e1ff` | Informational (same as primary) |
| Premium | `--color-premium` | `#f59e0b` | Premium tier indicators |
| Text primary | `--color-text-primary` | `#f8fafc` | Body text |
| Text secondary | `--color-text-secondary` | `#94a3b8` | Secondary/muted text |
| Text muted | `--color-text-muted` | `#64748b` | Placeholder, disabled |
| Code/editor panel | *(hardcoded exception)* | `#0a1020` | Code blocks, console panels only |

### Light mode (`data-theme='light'`)

| Token | Hex |
|---|---|
| Background | `#e9edf2` |
| Surface | `#ffffff` |
| Primary | `#ca8a04` (amber) |
| Secondary | `#dc2626` (red) |
| Accent | `#ea580c` (orange) |
| Text primary | `#071b3a` |
| Text secondary | `#364861` |

### How to reference colours in Tailwind

```tsx
// Semantic (always prefer these)
bg-primary/10        border-primary/30       text-primary
bg-secondary/10      border-secondary/30     text-secondary
bg-accent/10         text-success            text-danger

// Direct hex — only in these two cases:
bg-[#030612]   // page background fallback
bg-[#0a1020]   // code/editor panels only
```

---

## 5. Typography

### Font families

| Family | Variable | Usage |
|---|---|---|
| Plus Jakarta Sans | `font-sans` (default) | Body text, labels, inputs, all prose |
| Outfit | `font-outfit` | Headings (`h1`–`h6`) only |

### Scale conventions

| Purpose | Classes |
|---|---|
| Page / section heading | `font-outfit text-3xl font-black` or `text-2xl font-black` |
| Sub-heading | `text-lg font-bold` or `text-base font-bold` |
| Body | `text-sm text-text-secondary` |
| Micro label / eyebrow | `text-[10px] font-black uppercase tracking-[0.24em] text-slate-500` |
| Micro label (primary colour) | `text-[10px] font-black uppercase tracking-[0.25em] text-primary` |
| Nano label | `text-[9px] font-black uppercase tracking-[0.22em] text-slate-500` |
| Sidebar nav item | `font-semibold text-sm` |
| Role badge | `text-[10px] font-black uppercase tracking-widest` |
| Luxury gradient text | `text-luxury-gradient` (applies the `--luxury-gradient` background clip) |

---

## 6. Component Patterns

### Cards

```tsx
// Standard glass card
<div className="glass-card p-8">...</div>

// Tinted glass card (primary theme)
<div className="glass-card p-8 bg-primary/5 border-primary/20">...</div>

// Subtle panel (inside a card)
<div className="theme-panel rounded-2xl p-6">...</div>

// Softer panel (nested)
<div className="theme-panel-subtle rounded-xl p-4">...</div>
```

`glass-card` gives: `background: var(--glass-card-bg)`, `backdrop-filter: blur(40px)`, `border-radius: 2.5rem`, `border: 1px solid var(--glass-card-border)`.

### Buttons

| Variant | Classes | Use for |
|---|---|---|
| Primary CTA | `rounded-xl bg-primary text-black font-black text-xs uppercase tracking-widest` | Main action |
| Secondary CTA | `rounded-xl bg-secondary text-black font-black text-xs uppercase tracking-widest` | Secondary action |
| Luxury / ghost | `btn-luxury` | Tertiary, modal-level actions |
| Destructive | `rounded-xl bg-danger/10 border border-danger/30 text-danger font-bold text-xs` | Delete / irreversible |
| Icon button | `rounded-xl bg-white/[0.03] border border-white/[0.06] hover:bg-white/[0.06]` | Toolbar icons |

**Border-radius rule:** all buttons use `rounded-xl`. Never `rounded-lg`, `rounded-md`, or `rounded-full` for buttons.

### Inputs

```tsx
// Standard text input
<input className="glass-input" />

// Focus state is handled automatically by .glass-input:focus
// Do not override focus styles with ring-* utilities
```

### Sidebar nav active state

```tsx
// Active item indicator — left border pill
<div className="absolute left-[-2px] top-1/2 -translate-y-1/2 w-1 h-5 bg-primary rounded-xl
  shadow-[0_0_8px_rgb(var(--color-primary-glow)/0.45)]" />

// Active item background
"bg-primary/[0.07] border border-primary/[0.15]"

// Inactive item hover
"hover:bg-white/[0.04]"
```

### Glow / ambient effects

```tsx
// Page-level ambient orbs (place inside the root layout div)
<div className="absolute top-[-10%] right-[-10%] w-[800px] h-[800px]
  bg-primary/5 rounded-full blur-[160px] pointer-events-none" />
<div className="absolute bottom-[-10%] left-[-10%] w-[600px] h-[600px]
  bg-secondary/5 rounded-full blur-[140px] pointer-events-none" />

// Element glow (e.g. active icon)
shadow-[0_0_8px_rgb(var(--color-primary-glow)/0.45)]

// Button hover glow
shadow-[0_0_30px_rgba(255,0,225,0.3)]   // secondary/pink
shadow-[0_10px_22px_rgb(var(--color-primary-glow)/0.18)]  // primary/cyan
```

### Tables

```tsx
// Table head
<thead className="theme-table-head">

// Table row
<tr className="theme-row">  // includes hover via CSS
```

### Tooltips

```tsx
<div className="theme-tooltip px-3 py-2 text-xs">...</div>
```

### Scrollbars

Globally styled via CSS. Use `.custom-scrollbar` on overflow containers that need the thin styled track. Never style scrollbars inline.

---

## 7. Spacing & Radius Reference

| Context | Value |
|---|---|
| Card padding (large) | `p-10` |
| Card padding (standard) | `p-8` |
| Card padding (compact) | `p-6` |
| Panel gap | `gap-8` |
| Section gap | `gap-6` |
| Element gap | `gap-4` |
| Glass card radius | `rounded-[2.5rem]` (via `.glass-card`) |
| Panel / sub-card radius | `rounded-2xl` |
| Button / input radius | `rounded-xl` |
| Badge / chip radius | `rounded-full` |
| Icon button | `rounded-xl` |

---

## 8. Status & State Labels

| State | Label |
|---|---|
| Active skill / config | **Deployed** |
| Inactive / off | **Archived** |
| Agent session running | **Active** |
| Agent session ended | **Archived** |
| Mission in progress | **In Progress** |
| Mission completed | **Complete** |
| Mission blocked | **Blocked** |
| Session awaiting approval | **Awaiting Checkpoint** |
| Upload / import success | **Deployed** (not "Published") |

---

## 9. Micro-copy Rules

1. **Button labels** are always `UPPERCASE` when using the primary CTA pattern. Use sentence case only for secondary / text links.
2. **Eyebrow labels** (the tiny headers above form fields, card sections, stat values) must be `text-[10px] font-black uppercase tracking-[0.24em]` — never regular-weight.
3. **Placeholder text** uses sentence case, e.g. `"e.g. Q2 Strategy Review…"`.
4. **Error messages** are sentence case, start with the problem, end with what to do.
5. **Empty states** follow the pattern: bold noun phrase headline + one-sentence description underneath.
6. **Confirmation dialogs** use the action verb as the confirm button, e.g. "Delete Cluster", not "Yes" or "OK".

---

## 10. What to Never Do

| Do not | Use instead |
|---|---|
| Use "Tenant", "Organisation", "Company", "Account" in user-facing copy | **Hub** |
| Use "Team", "Department", "Squad" in user-facing copy | **Cluster** |
| Use "Task", "Ticket", "Work item", "Assignment" in user-facing copy | **Mission** |
| Use "Agent", "Bot" in user-facing labels | **Persona** |
| Use "Client", "Customer", "Partner" for the external role | **Receiver** |
| Use "Super Admin", "Root Admin", "System Admin" | **Sovereign Admin** |
| Use "Review Queue", "Approval Queue" | **Audit Queue** |
| Use "Published" or "Live" as a deployment state | **Deployed** |
| Rename "Dashboard" — it stays as Dashboard | Dashboard is not a LENS concept synonym |
| Hard-code `#00e1ff`, `#8b5cf6`, etc. | `text-primary`, `bg-secondary/10`, etc. |
| Use `rounded-lg` or `rounded-full` on buttons | `rounded-xl` |
| Add inline `style=` colour overrides | CSS variable via Tailwind token |
| Use `font-bold` for eyebrow/micro labels | `font-black` |
| Import `PrismaClient` directly | Use `prisma` singleton from `server/src/lib/prisma.ts` |
| Write `// Comment explaining what code does` | Only comment the non-obvious *why* |
