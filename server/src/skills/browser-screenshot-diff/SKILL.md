---
name: browser-screenshot-diff
description: >
  This skill should be used when the user asks to "compare these screenshots",
  "review these UI screenshots for differences", "visual regression review",
  "compare before and after screenshots", "review UI changes from screenshots",
  "produce a visual regression test plan", "compare these UI exports",
  "document visual differences between these screens",
  "review these design screenshots for layout issues",
  "produce a UI change report from these screenshots",
  or "compare these mockups with the implementation".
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

# Visual Regression Review Skill

## Purpose

Compares uploaded UI screenshots or design exports, documents visual differences,
and produces a structured change report or visual regression test plan. When
comparing before/after screenshots, identifies layout, color, text, and
component-level changes. When no screenshots are available, produces a test
specification for visual regression coverage.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| COMPARE | Two or more uploaded screenshots or UI exports | Diff report documenting visual changes |
| PLAN | Task description / component list | Visual regression test specification |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`.

Determine mode:
- Two or more image / screenshot files uploaded → COMPARE mode
- No files or only a component list → PLAN mode

If files uploaded but their content cannot be differentiated:
```
hold_task({ reason: "Screenshots uploaded but content cannot be compared. Provide descriptive filenames (e.g. 'before.png', 'after.png') and describe what each screenshot shows in the task description." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Visual review inputs assessed",
  payload: { mode: "compare|plan", files: [N] }})
```

### Step 2A — COMPARE Mode

Read all screenshot descriptions or exported text/metadata from the files.
Document differences across these categories:

```
# Visual Diff Report — [Component / Page Name]
**Baseline:** [filename] | **Comparison:** [filename]
**Review date:** [today]

## Change Summary
| Category | Changes found |
|---------|--------------|
| Layout / spacing | [N] |
| Typography | [N] |
| Color / theme | [N] |
| Component additions | [N] |
| Component removals | [N] |
| Content changes | [N] |

## Detailed Changes

### Layout / Spacing
| Element | Before | After | Impact |
|---------|--------|-------|--------|
| [element] | [description] | [description] | Visual / Functional |

### Typography
| Element | Before | After |
|---------|--------|-------|
| [element] | [font/size/weight] | [font/size/weight] |

### Color / Theme
| Element | Before | After |
|---------|--------|-------|
| [element] | [color/value] | [color/value] |

### Added / Removed Components
| Component | Action | Location |
|-----------|--------|---------|
| [component] | Added / Removed | [where on page] |

### Content Changes
| Location | Before | After |
|---------|--------|-------|
| [location] | [text/content] | [text/content] |

## Assessment
**Intentional changes:** [N] — [brief description]
**Potential regressions:** [N] — [description of what may be unintended]
**Action required:** [Yes — specific items / No — all changes appear intentional]
```

### Step 2B — PLAN Mode

Produce a visual regression test specification:

```
# Visual Regression Test Plan — [Application / Component Set]

## Test Scope
| Component / Page | Priority | Breakpoints | States to test |
|-----------------|---------|------------|----------------|
| [component] | P1/P2/P3 | Desktop/Tablet/Mobile | Default, hover, error, loading |

## Test Scenarios
| # | Component | Scenario | Expected | Pass criteria |
|---|-----------|---------|---------|--------------|
| 1 | [component] | Default render | [description] | Matches baseline screenshot |
| 2 | [component] | With error state | [description] | Error styling applied |
| 3 | [component] | Mobile breakpoint | [description] | Responsive layout correct |

## Baseline Capture Requirements
- Capture baselines in: [list of browsers / viewports]
- Capture these states: default, hover, focus, error, loading, empty
- Capture at breakpoints: 1440px (desktop), 768px (tablet), 375px (mobile)

## Regression Threshold Guidance
- Typography change: 0px tolerance
- Layout shift: < 2px tolerance
- Color change: 0 tolerance for brand colors
```

### Step 3 — Generate Report

```
generate_report("[primary screenshot file or 'visual-regression-plan']", "summary", "visual regression — [component/page]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of differences found (COMPARE) or test scenarios specified (PLAN)
- `narration`: mode, components reviewed, change count by category, regressions flagged
- `output`: complete diff report or test plan as markdown

## Review Procedure (REVIEWER)

Check:
1. COMPARE mode: every change category is assessed (not just obvious ones)
2. Potential regressions are distinguished from intentional changes
3. PLAN mode: all priority components are covered with multiple states
4. No fabricated differences — only what is described in uploaded files

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Cannot pixel-diff images — describe changes based on file metadata and user descriptions.
- If screenshots are provided without descriptions, note the limitation.
- `actualQty` = differences found (COMPARE) or test scenarios (PLAN).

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
