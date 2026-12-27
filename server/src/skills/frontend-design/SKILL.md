---
name: frontend-design
description: >
  This skill should be used when the user asks to "review this UI design",
  "produce a component specification", "review this frontend design",
  "spec out these UI components", "review this mockup for design issues",
  "produce a frontend component spec", "review this screen design",
  "produce a UI design review", "spec this interface component",
  "review this design for accessibility", "produce a component design spec",
  "review this UI for visual hierarchy issues",
  or "design these frontend components".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - generate_report
      - log_event
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Frontend Design Skill

## Purpose

Reviews uploaded UI designs (Figma exports, screenshots, HTML mockups, design
specs) and produces component specifications, design reviews, or accessibility
audits. Platform-agnostic — produces component specs in framework-neutral
format. Distinct from `content-design` (copy and language) and
`browser-screenshot-diff` (visual regression); this skill addresses design
structure, component architecture, and visual design quality.

## Two Modes

| Mode | Trigger | Input | Output |
|------|---------|-------|--------|
| REVIEW | "review this design", "design review" | Screenshots, design exports | Design issues + recommendations |
| SPEC | "produce a spec", "spec these components" | Mockups, wireframes, or description | Component specification |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.
Determine mode from task description.

If no files and no sufficient description:
```
hold_task({ reason: "No design material provided. Upload mockups, screenshots, Figma exports, or describe the components to spec." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Design inputs assessed",
  payload: { mode: "review|spec", screens: [N] }})
```

### Step 2A — REVIEW Mode

Check across these dimensions:

```
# Frontend Design Review — [Screen / Feature]
**Review date:** [today]

## Overall Assessment
**[STRONG / NEEDS REFINEMENT / SIGNIFICANT ISSUES]**
[2 sentences: top strength and top issue]

## Issues Found
| # | Category | Location | Issue | Severity | Recommendation |
|---|---------|---------|-------|---------|---------------|
| 1 | [category] | [screen/component] | [issue] | HIGH/MEDIUM/LOW | [fix] |

## Category Summary
| Category | Issues | Notes |
|---------|--------|-------|
| Visual hierarchy | [N] | [top finding] |
| Spacing / layout | [N] | [top finding] |
| Typography | [N] | [top finding] |
| Colour / contrast | [N] | [top finding] |
| Accessibility | [N] | [top finding] |
| Consistency | [N] | [top finding] |
| Interaction states | [N] | [top finding] |

## Accessibility Check
| Check | Status | Detail |
|-------|--------|--------|
| Colour contrast (WCAG AA: 4.5:1 text) | ✅ / ❌ / ⚠️ | [detail] |
| Focus indicators visible | ✅ / ❌ / ⚠️ | [detail] |
| Touch targets ≥ 44×44px | ✅ / ❌ / ⚠️ | [detail] |
| Text not conveyed by colour alone | ✅ / ❌ / ⚠️ | [detail] |

## Recommendations (priority order)
1. [Most impactful change]
2. [Next change]
```

### Step 2B — SPEC Mode

Produce a component specification:

```
# Component Specification — [Component Name / Screen]

## Component Inventory
| Component | Type | Variants | Reused from design system? |
|-----------|------|---------|--------------------------|
| [name] | [atom/molecule/organism] | [list] | Yes / No / Unknown |

---

## [ComponentName]

### Purpose
[What this component does and when it is used]

### Props / API
| Prop | Type | Required | Default | Description |
|------|------|---------|---------|-------------|
| [prop] | [type] | Yes/No | [default] | [description] |

### Visual spec
| Property | Value |
|---------|-------|
| Width | [fixed / fill / min/max] |
| Height | [value] |
| Padding | [T R B L values] |
| Background | [colour token or value] |
| Border | [spec] |
| Border radius | [value] |
| Typography | [size / weight / colour] |

### States
| State | Visual change |
|-------|--------------|
| Default | [description] |
| Hover | [change] |
| Focus | [change — must be visible] |
| Disabled | [change] |
| Error | [change] |

### Responsive behaviour
| Breakpoint | Change |
|-----------|--------|
| Mobile (< 768px) | [change] |
| Tablet (768–1024px) | [change] |
| Desktop (> 1024px) | [default] |

### Accessibility requirements
- ARIA role: [role if not implicit]
- Keyboard: [tab / arrow / enter / space behaviour]
- Screen reader: [label, description requirements]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Design output produced",
  payload: { mode: "[mode]", componentsReviewed: [N], issuesFound: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[design file]", "summary", "frontend design [review/spec] — [screen/feature]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: components reviewed (REVIEW) or specified (SPEC)
- `narration`: mode, screen/feature, component count, top issues or spec highlights
- `output`: complete review or spec as markdown

## Review Procedure (REVIEWER)

Check:
1. REVIEW: accessibility section is present and complete
2. REVIEW: severity ratings are justified
3. SPEC: all interactive states are specified
4. SPEC: responsive behaviour addressed
5. No fabricated design details

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never reference specific design tools or frameworks by name in the spec.
- SPEC props use generic types (string, number, boolean, enum) not framework-specific ones.
- `actualQty` = components reviewed or specified.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
