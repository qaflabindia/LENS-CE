---
name: conventions
description: >
  This skill should be used when the user asks to "review code conventions",
  "audit project conventions", "check naming conventions", "review coding standards",
  "document project conventions", "produce a conventions guide", "audit this codebase for style consistency",
  "check if this code follows conventions", "review this project's standards",
  "produce a coding conventions reference", "audit this code for style violations",
  "review these files for consistency with project conventions",
  or "document the conventions used in this codebase".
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

# Conventions Skill

## Purpose

Reviews and documents code and project conventions from uploaded source files —
covering naming, file structure, formatting, patterns, and team-specific rules.
Operates in two modes: **AUDIT** (find violations against stated conventions) or
**DOCUMENT** (extract conventions from code and produce a reference guide).

---

## Convention Categories

| Category | What it covers |
|---------|---------------|
| **Naming** | Variables, functions, classes, files, directories — case style and semantics |
| **File structure** | Directory layout, file naming patterns, co-location rules |
| **Formatting** | Indentation, line length, import order, spacing |
| **Patterns** | Architectural patterns, module boundaries, abstraction rules |
| **Comments** | When to comment, docstring style, TODO conventions |
| **Testing** | Test file location, test naming, assertion style |
| **Git** | Branch naming, commit message format, PR title style |
| **Error handling** | How errors are raised, caught, and surfaced |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (source files, existing style guide, linter configs).

Determine mode:
- **AUDIT**: stated conventions provided + code to check against them
- **DOCUMENT**: code files provided + no stated conventions (extract from code)

If neither is clear:
```
hold_task({ reason: "Intent unclear. Upload either: (A) a conventions guide + code to audit against it, or (B) source files to extract conventions from." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Conventions review started",
  payload: { mode: "[AUDIT/DOCUMENT]", filesAnalysed: [N] }})
```

### Step 2 (AUDIT MODE) — Find Violations

For each convention category, scan the uploaded code for violations.

```
# Conventions Audit — [Project / File Set]
**Mode:** AUDIT
**Files analysed:** [N]

---

## Violations

### HIGH (inconsistency breaks tooling or readability significantly)
| # | Category | Convention | Violation | Location |
|---|---------|-----------|---------|---------|
| 1 | [category] | [rule] | [what was found] | [file:line] |

### MEDIUM (inconsistency; acceptable but should be resolved)
| # | Category | Convention | Violation | Location |
|---|---------|-----------|---------|---------|

### LOW (minor polish)
| # | Category | Convention | Violation | Location |
|---|---------|-----------|---------|---------|

---

## Compliance Summary
| Category | Violations | Compliance |
|---------|-----------|------------|
| Naming | [N] | [%] |
| File structure | [N] | [%] |
| Formatting | [N] | [%] |
| Patterns | [N] | [%] |

---

## Recommendations
1. [Priority fix 1]
2. [Priority fix 2]
```

### Step 2 (DOCUMENT MODE) — Extract and Document Conventions

Infer conventions from the code patterns observed.

```
# Project Conventions Reference — [Project Name]
**Mode:** DOCUMENT
**Inferred from:** [N] files
**Confidence:** [HIGH — consistent patterns / MEDIUM — some inconsistency noted / LOW — mixed signals]

---

## Conventions Reference

### Naming
- **Variables:** [observed pattern, e.g. "camelCase; boolean prefixed with is/has/can"]
- **Functions:** [observed pattern]
- **Classes/Types:** [observed pattern]
- **Files:** [observed pattern]
- **Directories:** [observed pattern]

### File Structure
[Describe the observed directory layout and co-location rules]

### Formatting
- **Indentation:** [spaces/tabs, N]
- **Line length:** [max observed]
- **Import order:** [observed grouping pattern]

### Patterns
[List architectural or design patterns consistently used]

### Error Handling
[Describe how errors are thrown and caught]

### Testing
[Test file location and naming patterns]

### Git
[Commit message format observed from any CHANGELOG or git log provided]

---

## Inconsistencies Noted
| Category | Pattern A | Pattern B | Frequency | Recommendation |
|---------|---------|---------|-----------|---------------|
| [category] | [pattern] | [pattern] | [N each] | [which to standardise on] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Conventions review complete",
  payload: { mode: "[AUDIT/DOCUMENT]", findings: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary source file]", "summary", "conventions [audit/reference] — [project name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: violations found (AUDIT) or conventions documented (DOCUMENT)
- `narration`: mode, files analysed, finding counts by severity or category count
- `output`: complete audit or reference document as markdown

## Review Procedure (REVIEWER)

Check:
1. Mode is stated (AUDIT or DOCUMENT)
2. All 8 convention categories are addressed
3. AUDIT: violations cite specific file/line
4. DOCUMENT: inconsistencies table is present
5. No invented conventions not evidenced in the code

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- DOCUMENT mode must not invent conventions — only document what is observed.
- AUDIT mode must cite specific locations, not give general feedback.
- `actualQty` = violations found (AUDIT) or convention rules documented (DOCUMENT).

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
