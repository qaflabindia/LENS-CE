---
name: spec-driven-development
description: >
  This skill should be used when the user asks to "drive development from this spec",
  "produce an implementation plan from this specification", "spec-driven dev for this feature",
  "turn this spec into a development plan", "produce tasks from this specification",
  "implement this from the spec", "produce an implementation from this requirements doc",
  "drive implementation from this feature spec", "produce an implementation roadmap from this spec",
  "produce test stubs from this specification", "produce a development plan from this PRD",
  "turn this product spec into a technical implementation plan",
  or "spec-first development for this feature".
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
      - validate_file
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

# Spec-Driven Development Skill

## Purpose

Reads uploaded specification documents (PRD, feature spec, RFC, API spec,
user stories) and produces a phased, test-first implementation plan. Outputs:
interface definitions, acceptance test stubs, phased task breakdown, and a
dependency map. Designed to make the spec the single source of truth
throughout implementation.

## Spec-Driven Principles

1. **The spec defines done** — every implementation task maps to a specific
   spec requirement. Nothing gets built that is not in the spec.
2. **Test first** — acceptance tests are written before implementation tasks.
   A task is not complete until its test passes.
3. **Interface before implementation** — define types, schemas, and contracts
   before writing handlers or logic.
4. **Phased delivery** — break the spec into phases where each phase delivers
   a testable, deployable slice.
5. **Spec gaps are blockers** — ambiguous or missing requirements must be
   resolved before implementation begins.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each. For structured specs
(JSON, YAML, CSV), also call `validate_file`.

Accepted spec formats:
- Product requirements document (PRD) — `.md`, `.txt`, `.docx` export
- API specification — OpenAPI YAML, JSON, or written spec
- RFC or technical design document
- User story list — CSV, text, or Jira/Linear export
- Feature brief or one-pager

If no spec or requirements material:
```
hold_task({ reason: "No specification provided. Upload the feature spec, PRD, API spec, or user stories to drive implementation from." })
```

Determine:
- **Feature or system name**
- **Spec type** — PRD / API spec / RFC / user stories
- **Language / stack** — from task description or existing code references
- **Scope** — frontend / backend / full-stack / API only

Log:
```
log_event({ eventType: "PROGRESS", message: "Spec loaded and assessed",
  payload: { specType: "[type]", requirementsCount: [N], stack: "[stack]" }})
```

### Step 2 — Parse Requirements

Extract and number every distinct requirement from the spec:
- Functional requirements (what the system must do)
- Non-functional requirements (performance, security, accessibility)
- Constraints (must use X technology, must not break Y)
- Explicit out-of-scope items

Flag ambiguities:
```
## Spec Gaps (must be resolved before implementation)
| # | Requirement | Ambiguity | Question |
|---|------------|---------|---------|
| 1 | [req text] | [what is unclear] | [specific question to ask] |
```

If gaps are critical and block implementation:
```
hold_task({ reason: "Spec has [N] unresolved ambiguities that block implementation: [list key questions]." })
```

### Step 3 — Produce Implementation Plan

```
# Spec-Driven Implementation Plan — [Feature Name]
**Spec type:** [type] | **Stack:** [stack] | **Date:** [today]

---

## Requirements Inventory
| # | Requirement | Type | Phase | Acceptance test |
|---|------------|------|-------|----------------|
| R1 | [requirement statement] | Functional / NFR / Constraint | [1/2/3] | [test stub ID] |

## Spec Gaps
[Table from Step 2, or "No ambiguities identified."]

---

## Interface Definitions

### Data Models / Schemas
\`\`\`[language or pseudo-schema]
[Type definitions, interfaces, or schema derived directly from the spec.
No implementation — types and shapes only.]
\`\`\`

### API Contract (if applicable)
| Endpoint | Method | Request | Response | Requirement |
|---------|--------|---------|---------|------------|
| [/path] | [METHOD] | [body shape] | [response shape] | R[N] |

---

## Acceptance Tests (Test Stubs)

\`\`\`[language]
// [T1] — Requirement R1: [requirement text]
describe('[feature]', () => {
  it('[test description derived from requirement]', async () => {
    // Arrange: [setup derived from spec]
    // Act: [action derived from spec]
    // Assert: [expected outcome from spec]
    expect(true).toBe(false); // RED — stub, replace with real assertion
  });
});

// [T2] — Requirement R2: [requirement text]
it('[test description]', async () => {
  // [same structure]
});
\`\`\`

---

## Phased Implementation Plan

### Phase 1 — [Foundation / Core / MVP slice]
**Delivers:** [what is usable after this phase]
**Requirements covered:** R[N], R[N], R[N]

| # | Task | Acceptance test | Effort | Depends on |
|---|------|----------------|--------|------------|
| 1.1 | [Define interface types] | — | [Xh] | — |
| 1.2 | [Implement X handler] | T[N] | [Xh] | 1.1 |
| 1.3 | [Wire routing] | T[N] | [Xh] | 1.2 |

**Phase exit criteria:** [what must be true — all P1 tests passing]

---

### Phase 2 — [Extended behaviour / Secondary features]
**Delivers:** [what this adds]
**Requirements covered:** R[N], R[N]

| # | Task | Acceptance test | Effort | Depends on |
|---|------|----------------|--------|------------|
| 2.1 | [task] | T[N] | [Xh] | 1.3 |

---

### Phase 3 — [Polish / NFR / Edge cases]
**Delivers:** [completion]
**Requirements covered:** R[N] (NFRs)

---

## Requirement Coverage Matrix
| Requirement | Phase | Task | Acceptance test | Status |
|------------|-------|------|----------------|--------|
| R1 | 1 | 1.2 | T1 | Pending |
| R2 | 1 | 1.3 | T2 | Pending |

**Coverage:** [N] / [N] requirements mapped to tasks ([%])
**Unmapped:** [Any requirement not yet assigned to a task — flag as gap]

---

## Implementation Notes
- [Key design decision derived from spec]
- [Constraint that affects implementation approach]
- [Assumption made where spec was silent]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Implementation plan produced",
  payload: { requirementsCount: [N], phases: [N], tasks: [N], testStubs: [N], gaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[spec file]", "both", "spec-driven implementation plan — [feature name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total requirements mapped to tasks
- `narration`: feature name, spec type, requirements count, phases, test stubs, gaps found
- `output`: complete implementation plan as markdown

## Review Procedure (REVIEWER)

Check:
1. Every requirement in the spec has a row in the coverage matrix
2. Acceptance test stubs are in RED state (failing until implemented)
3. Interface definitions derived from spec, not invented
4. Spec gaps are explicit — none silently resolved
5. Phase exit criteria are testable

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never add requirements not in the spec — note as `[Out of spec — not included]`.
- Interface definitions must be derived from spec, not from assumed best practices.
- `actualQty` = total requirements mapped to implementation tasks.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
validate_file(filename?: string) → { passed, errorCount, warningCount, checks[], summaryText }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
