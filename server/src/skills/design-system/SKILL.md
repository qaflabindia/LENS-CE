---
name: design-system
description: >
  This skill should be used when the user asks to "review this design system",
  "document the design system", "audit the design system", "produce a design system guide",
  "review design tokens", "document component library conventions",
  "audit design consistency across these components", "produce a design system reference",
  "review the design system for gaps", "document the token system",
  "produce a component inventory for the design system", "review design system coverage",
  "audit the visual language for consistency",
  or "produce a design system documentation guide".
version: 1.0.0
domain: documents
policy: DOC_OPS_V1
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

# Design System Skill

## Purpose

Reviews and documents design systems — covering design tokens, component inventory,
usage patterns, accessibility, and documentation gaps. Operates in two modes:
**AUDIT** (find gaps and inconsistencies in an existing design system) or
**DOCUMENT** (produce a design system reference from component code and token files).

---

## Design System Layers

| Layer | What it covers |
|-------|---------------|
| **Tokens** | Colour, typography, spacing, shadow, border-radius, z-index primitives |
| **Components** | Atoms (button, input, icon), molecules (card, form group), organisms (nav, modal) |
| **Patterns** | Composed UI patterns: forms, tables, navigation flows |
| **Guidelines** | When/how to use components; tone, imagery, motion |
| **Accessibility** | Contrast ratios, ARIA patterns, keyboard navigation, focus management |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (CSS/token files, component source code, existing docs, screenshots or design specs).

Determine mode:
- **AUDIT**: existing design system provided — find gaps and inconsistencies
- **DOCUMENT**: component code and tokens provided — produce reference documentation

If neither a component library nor a token file is present:
```
hold_task({ reason: "No design system material provided. Upload: design token files (CSS variables, design tokens JSON), component source files, or existing documentation to review." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Design system review started",
  payload: { mode: "[AUDIT/DOCUMENT]", filesProvided: [N] }})
```

### Step 2 (AUDIT MODE) — Find Gaps and Inconsistencies

Review each layer for completeness and consistency.

```
# Design System Audit — [System Name]
**Mode:** AUDIT

---

## Overall Assessment
**[SOLID / NEEDS WORK / SIGNIFICANT GAPS]**
[2 sentences: strongest layer and most critical gap]

---

## Token Layer

### Findings
| Severity | Finding | Location |
|---------|---------|---------|
| HIGH | [e.g. "No semantic colour tokens — raw hex used in components"] | [file] |
| MEDIUM | [e.g. "Spacing scale has gaps: 12px missing between 8 and 16"] | [file] |
| LOW | [e.g. "Shadow tokens not documented"] | [file] |

### Token Inventory
| Token category | Count | Coverage |
|---------------|-------|---------|
| Colour | [N] | [complete / partial / missing] |
| Typography | [N] | [complete / partial / missing] |
| Spacing | [N] | [complete / partial / missing] |
| Border / radius | [N] | [complete / partial / missing] |

---

## Component Layer

### Component Inventory
| Component | Documented | Variants | Accessibility | Issues |
|-----------|-----------|---------|--------------|--------|
| [name] | ✓/✗ | [N] | ✓/✗ | [issue or "None"] |

### Missing Components
| Missing | Needed because |
|---------|---------------|
| [component] | [evidence from code of it being needed] |

---

## Accessibility Findings
| Check | Status | Notes |
|-------|--------|-------|
| Colour contrast (WCAG AA) | ✓/✗ | [details] |
| Focus visible | ✓/✗ | |
| ARIA labels on interactive elements | ✓/✗ | |
| Keyboard navigation | ✓/✗ | |

---

## Recommendations (priority order)
1. [Critical gap to fix]
2. [Second priority]
3. [Third priority]
```

### Step 2 (DOCUMENT MODE) — Produce Design System Reference

```
# Design System Reference — [System Name]
**Mode:** DOCUMENT
**Version:** [version if found in token file]

---

## Design Tokens

### Colour
| Token | Value | Usage |
|-------|-------|-------|
| `[--color-primary]` | `[value]` | [when to use] |

### Typography
| Token | Value | Usage |
|-------|-------|-------|
| `[--font-size-base]` | `[value]` | |

### Spacing
| Token | Value |
|-------|-------|
| `[--spacing-1]` | `[4px]` |

*(Complete for all token categories found)*

---

## Component Reference

### [Component Name]

**Purpose:** [what it does and when to use it]
**Variants:** [list variants]

**Props / API:**
| Prop | Type | Default | Description |
|------|------|---------|-------------|
| `[prop]` | `[type]` | `[default]` | [description] |

**Usage example:**
```[language]
[example usage]
```

**Do / Don't:**
- Do: [correct usage]
- Don't: [misuse to avoid]

*(Repeat for each component)*

---

## Accessibility Reference
[Summarise patterns used: ARIA roles, keyboard behaviour, focus management]

---

## Documentation Gaps
| Missing | Priority |
|---------|---------|
| [what is not documented] | HIGH / MEDIUM / LOW |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Design system review complete",
  payload: { mode: "[AUDIT/DOCUMENT]", findings: [N], components: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary design file]", "summary", "design system [audit/reference] — [system name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: components inventoried or findings produced
- `narration`: mode, system name, component count, token categories, accessibility status, gap count
- `output`: complete audit or reference document as markdown

## Review Procedure (REVIEWER)

Check:
1. Mode is stated (AUDIT or DOCUMENT)
2. All 5 layers addressed
3. Accessibility checks present in both modes
4. AUDIT: findings cite specific file or location
5. DOCUMENT: every component has a usage example

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- DOCUMENT mode must not invent token values — only document what is in the files.
- Accessibility section is required in both modes.
- `actualQty` = components inventoried (DOCUMENT) or total findings (AUDIT).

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
