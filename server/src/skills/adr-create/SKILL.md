---
name: adr-create
description: >
  This skill should be used when the user asks to "create an ADR",
  "write an Architecture Decision Record", "document this architectural decision",
  "create an ADR for this technical choice", "record this design decision as an ADR",
  "write up this architecture choice", "produce an ADR for this approach",
  "document why we chose this technology", "create an architectural decision record",
  "write an ADR for this design", "record this technical decision",
  or "produce a structured architecture decision document".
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

# ADR Creation Skill

## Purpose

Produces a well-structured Architecture Decision Record (ADR) from uploaded
context documents, design notes, meeting summaries, or task descriptions.
Follows the MADR (Markdown Architectural Decision Records) format — the most
widely adopted ADR standard.

## ADR Status Values

| Status | Meaning |
|--------|---------|
| Proposed | Under discussion, not yet decided |
| Accepted | Decision made and active |
| Superseded by ADR-XXXX | Replaced by a newer decision |
| Deprecated | No longer relevant; decision reversed |
| Rejected | Considered but not adopted |

## What Makes a Good ADR

1. **Context is concrete** — describe the situation that forced a decision,
   including constraints and forces at play.
2. **Decision is a single clear choice** — not a list of options or a description
   of the analysis. "We will use X" not "We considered X and Y".
3. **Consequences are honest** — both positive and negative outcomes, including
   known trade-offs.
4. **Alternatives are not strawmen** — each alternative must be a real option
   that was genuinely considered.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

Look for:
- Design notes or meeting summaries
- Technical spike results or proof-of-concept output
- Option comparison documents
- Constraints described (team skills, budget, deadline, existing stack)
- The decision already made or being proposed

If content is too sparse to produce a meaningful ADR:
```
hold_task({ reason: "Not enough context for an ADR. Describe: (1) the architectural problem, (2) the decision made or being proposed, (3) the alternatives that were considered." })
```

Determine:
- ADR number (from task description or use `XXXX` as placeholder)
- Decision status

Log:
```
log_event({ eventType: "PROGRESS", message: "ADR context assessed",
  payload: { decisionStatus: "[status]", alternativesFound: [N] }})
```

### Step 2 — Draft the ADR

```markdown
# ADR-[XXXX]: [Short title — the decision in a few words]

**Date:** [YYYY-MM-DD]
**Status:** [Proposed / Accepted / Deprecated / Superseded by ADR-XXXX]
**Deciders:** [Role(s) or names who made this decision]
**Relates to:** [ADR-XXXX — if supersedes or relates to a prior ADR]

---

## Context and Problem Statement

[2–4 paragraphs: the situation that makes a decision necessary.
Describe the forces and constraints — not the options, just the problem.]

## Decision Drivers

- [Driver 1 — a force or requirement that shapes the decision]
- [Driver 2]
- [Driver 3]

## Considered Options

1. [Option A — the name only here]
2. [Option B]
3. [Option C — include "Do nothing" if it was a genuine option]

## Decision Outcome

**Chosen option:** [Option X]

**Because:** [1–3 sentences: why this option best satisfies the decision drivers]

### Positive Consequences

- [Positive outcome 1]
- [Positive outcome 2]

### Negative Consequences (Trade-offs Accepted)

- [Trade-off 1 — be specific and honest]
- [Trade-off 2]

---

## Pros and Cons of the Options

### Option A — [Name]

**Description:** [What this option is]

**Pros:**
- [Advantage relative to the decision drivers]

**Cons:**
- [Disadvantage — why it was not chosen or what it costs]

---

### Option B — [Name]

**Description:** [What this option is]

**Pros:**
- [Advantage]

**Cons:**
- [Disadvantage]

---

### Option C — [Name]

[Same format]

---

## Links and References

- [Link to spike result, design doc, or related ADR if applicable]
- [External reference that informed the decision]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "ADR drafted",
  payload: { adrNumber: "[number]", status: "[status]", alternativeCount: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of ADRs produced
- `narration`: ADR number, decision title, status, alternatives considered count, key trade-off noted
- `output`: complete ADR as markdown

## Review Procedure (REVIEWER)

Check:
1. Decision section states a single clear choice — not analysis
2. Consequences section includes at least one negative consequence (trade-off)
3. Each option has at least one pro and one con
4. Context section describes the problem, not the solution
5. Status is set appropriately

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never invent constraints or context not present in source material.
- Consequences must include negative consequences — no all-positive ADRs.
- `actualQty` = number of ADRs produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
