---
name: skill-optimiser
description: >
  This skill should be used when the user asks to "optimise this skill",
  "improve this skill file", "review this SKILL.md", "audit this skill definition",
  "make this skill better", "review this agent skill for gaps", "improve this skill's trigger phrases",
  "fix this skill's procedure", "review and improve this skill definition",
  "audit this skill for quality", "optimise this agent skill file",
  "find gaps in this skill", "improve this workflow skill",
  or "review this skill and produce an improved version".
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

# Skill Optimiser

## Purpose

Reviews and improves agent skill definition files (SKILL.md or equivalent).
Applies skill quality principles across 8 dimensions, detects conflicts and gaps,
and produces an annotated review plus a fully improved version of the skill.
Platform-agnostic — works with any agent skill format that follows the
frontmatter + procedure + constraints pattern.

---

## Skill Quality Dimensions

| Dimension | What good looks like | Common failures |
|-----------|---------------------|----------------|
| **Trigger clarity** | ≥3 quoted first-person trigger phrases; distinct from other skills | Vague description; triggers overlap with sibling skills |
| **Scope precision** | One coherent task class; clear what is NOT in scope | Catch-all skill; mixes unrelated domains |
| **Frontmatter completeness** | name, description, version, domain, policy, governance, agents all present | Missing `description` (skill silently dropped); missing governance |
| **Procedure completeness** | Every step is actionable; no "figure it out" gaps; hold_task defined | Passive steps; missing hold_task for missing inputs |
| **Capability fit** | Only uses capabilities that exist in the registry | Invented capability names; missing claim_task / submit_task |
| **Output contract** | actualQty is precisely defined; output format stated | "actualQty = N things" — N is undefined |
| **Constraint precision** | Explicit prohibitions; what the skill must NOT do | Only positive instructions; no refusals |
| **Testability** | Review checklist items are verifiable by a REVIEWER agent | Vague checks: "ensure quality is good" |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If no skill file is provided:
```
hold_task({ reason: "No skill file uploaded. Upload the SKILL.md file (or equivalent) to review." })
```

Determine:
- Skill name and domain
- Target platform (if specified) or treat as generic
- Whether sibling skills were uploaded for overlap analysis

Log:
```
log_event({ eventType: "PROGRESS", message: "Skill optimiser loaded",
  payload: { skillName: "[name]", domain: "[domain]", fileLength: [chars] }})
```

### Step 2 — Apply Quality Dimensions

Assess each of the 8 dimensions. Produce findings with direct quotations from the skill file.

Severity levels:
- **HIGH** — blocks correct agent behaviour (skill not discovered, wrong tools called, no governance)
- **MEDIUM** — reduces reliability or output quality
- **LOW** — polish; the skill works but could be cleaner

### Step 3 — Produce Review and Improved Version

```
# Skill Optimiser Report — [Skill Name]
**File type:** SKILL.md
**Review date:** [today]
**Overall assessment:** [STRONG / NEEDS REFINEMENT / SIGNIFICANT GAPS]

[2 sentences: strongest element and the most critical gap]

---

## Findings

### HIGH severity (blocks correct behaviour)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|
| 1 | [dimension] | [specific issue with quote] | [section / line approx] |

### MEDIUM severity (reduces quality)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|

### LOW severity (polish)
| # | Dimension | Finding | Location |
|---|-----------|---------|---------|

---

## Trigger Phrase Analysis

**Current phrases:** [N]
**Overlap risk:** [LOW / MEDIUM — describe if any phrases are ambiguous or clash with sibling skills]

**Suggested additions:**
- "[new trigger phrase 1]"
- "[new trigger phrase 2]"

---

## Capability Audit

| Capability used | In registry? | Issue |
|----------------|-------------|-------|
| `claim_task` | ✓ | — |
| `[invented_cap]` | ✗ | Not in registry — remove or replace |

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
| [missing instruction] | [unpredictable behaviour it causes] | [draft instruction] |

---

## Improved Version

[Complete improved SKILL.md.
Incorporate all HIGH and MEDIUM fixes.
Annotate each change inline: `[CHANGED: reason]` or `[ADDED: reason]`.]

---

## Change Summary

| Section | Change | Type |
|---------|--------|------|
| [section] | [what changed] | Added / Improved / Removed / Reworded |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Skill optimiser complete",
  payload: { high: [N], medium: [N], low: [N], conflicts: [N], gaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[skill file]", "summary", "skill optimiser — [skill name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues found (all severity levels)
- `narration`: skill name, HIGH count, MEDIUM count, conflicts, gaps, trigger phrase delta
- `output`: complete review + improved version as markdown

## Review Procedure (REVIEWER)

Check:
1. All 8 quality dimensions are assessed
2. Conflicts table is present (even if "None")
3. Improved version incorporates all HIGH and MEDIUM fixes
4. Each change in the improved version is annotated with reason
5. Capability audit covers every capability named in the skill

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Preserve the original skill's intent — improve clarity, not purpose.
- Do not add trigger phrases that overlap with other skills unless the overlap is intentional.
- Never add capabilities not in the platform registry.
- `actualQty` = total issues found across all severity levels.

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
