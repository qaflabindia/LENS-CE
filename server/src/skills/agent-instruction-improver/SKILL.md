---
name: agent-instruction-improver
description: >
  This skill should be used when the user asks to "improve this agent instruction file",
  "review this system prompt", "improve this CLAUDE.md", "review this agent config",
  "improve this AI agent's instructions", "audit this system prompt for quality",
  "review this agent instruction document", "improve these agent instructions",
  "make this system prompt better", "review and improve this AI configuration",
  "audit this agent instruction file", "improve this AI agent configuration",
  or "review this agent prompt for gaps and improvements".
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

# Agent Instruction Improver Skill

## Purpose

Reviews and improves uploaded AI agent instruction files — system prompts,
CLAUDE.md files, agent configuration documents, or behaviour specifications.
Applies instruction quality principles: clarity, completeness, constraint
precision, example quality, and conflict-freedom. Produces an annotated
review and an improved version.

## Instruction Quality Dimensions

| Dimension | What good looks like | Common failures |
|-----------|---------------------|----------------|
| Role clarity | Agent knows exactly what it is and is not | Vague "helpful assistant" with no scope |
| Scope | Clear boundaries — what to do and what NOT to do | Missing refusals; over-broad permissions |
| Task instructions | Step-by-step where needed; imperative form | Passive voice; ambiguous verbs |
| Constraints | Explicit rules stated positively and negatively | Only positive instructions; no refusals |
| Examples | Concrete examples of expected output format | No examples; examples that contradict rules |
| Conflict-freedom | No two instructions contradict each other | Conflicting rules about the same situation |
| Completeness | Covers the agent's core use cases | Gaps that cause unpredictable behaviour |
| Tone guidance | Explicit tone and persona instructions | No tone → inconsistent voice |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If no instruction file:
```
hold_task({ reason: "No agent instruction file provided. Upload the system prompt, CLAUDE.md, or agent configuration file to review." })
```

Determine:
- Instruction file type (system prompt / CLAUDE.md / agent config / mixed)
- Agent's apparent role and purpose
- Target platform (if relevant)

Log:
```
log_event({ eventType: "PROGRESS", message: "Instruction file loaded",
  payload: { fileType: "[type]", instructionLength: [chars], sections: [N] }})
```

### Step 2 — Review

Apply each quality dimension. Produce findings with specific quotations from
the instruction file.

### Step 3 — Produce Review and Improved Version

```
# Agent Instruction Review — [Agent Name / File]
**File type:** [system prompt / CLAUDE.md / config]
**Review date:** [today]

## Overall Assessment
**[STRONG / NEEDS REFINEMENT / SIGNIFICANT GAPS]**
[2 sentences: strongest element and critical gap]

---

## Findings

### HIGH severity (blocks correct behaviour)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|
| 1 | [dimension] | [specific issue] | [section / line approx] |

### MEDIUM severity (reduces quality)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|

### LOW severity (polish)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|

---

## Conflicts Identified
| Instruction A | Instruction B | Conflict |
|-------------|-------------|---------|
| "[text]" | "[text]" | [how they contradict] |

*(If none: "No conflicts detected.")*

---

## Coverage Gaps
| Gap | Why it matters | Suggested addition |
|-----|---------------|-------------------|
| [missing instruction] | [what unpredictable behaviour it causes] | [draft instruction] |

---

## Improved Version

[Complete improved version of the instruction file.
Incorporate all HIGH and MEDIUM fixes. Note each change inline as `[CHANGED: reason]`
or `[ADDED: reason]`.]

---

## Change Summary
| Section | Change | Type |
|---------|--------|------|
| [section] | [what changed] | Added / Improved / Removed / Reworded |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Instruction review complete",
  payload: { high: [N], medium: [N], conflicts: [N], gaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[instruction file]", "summary", "agent instruction review — [agent name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues found
- `narration`: file type, agent purpose, HIGH count, conflicts found, gaps addressed
- `output`: complete review + improved version as markdown

## Review Procedure (REVIEWER)

Check:
1. All 8 quality dimensions assessed
2. Conflicts table present
3. Improved version includes all HIGH and MEDIUM fixes
4. Changes annotated with reason
5. No invented instructions beyond what is needed to fix identified gaps

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Preserve the author's intent — improve clarity, not meaning.
- Do not add instructions that change the agent's purpose.
- `actualQty` = total issues found across all dimensions.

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
