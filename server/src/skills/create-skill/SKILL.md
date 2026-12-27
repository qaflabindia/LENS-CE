---
name: create-skill
description: >
  This skill should be used when the user asks to "produce a SKILL.md for LENS",
  "draft a LENS skill definition from these requirements", "write a LENS skill document",
  "produce a skill specification for LENS", "draft a new LENS skill from this description",
  "generate a SKILL.md from these uploaded requirements", "write out a LENS skill file",
  "produce a LENS-compatible SKILL.md", "spec a LENS skill document from these inputs",
  "draft the SKILL.md content for this LENS skill",
  or "produce a LENS skill definition document from these uploaded files".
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

# Create Skill (LENS)

## Purpose

Creates a new, platform-validated LENS skill from requirements. Differs from the
generic `skill-development` skill by enforcing LENS-specific rules: the exact
LENS capability registry, the LENS frontmatter schema, the MAKER_CHECKER_GASTI
governance model, and the LENS file path convention. Produces a complete,
ready-to-deploy SKILL.md.

---

## LENS Capability Registry (complete list)

Use only these capability names. Invent none.

**DOER capabilities:**
`claim_task` · `list_shared_files` · `read_shared_file` · `generate_report` · `log_event` · `hold_task` · `submit_task` · `heartbeat` · `submit_visual_evidence` · `delegate_steps` · `skills_list` · `skill_view` · `skill_manage` · `validate_file`

**REVIEWER capabilities:**
`approve_task` · `reject_task` · `request_rework`

---

## LENS Skill Quality Checklist

| Check | Rule |
|-------|------|
| `name` | kebab-case; matches intended directory name |
| `description` | ≥3 quoted trigger phrases in first-person ("when the user asks to...") |
| `version` | Starts at `1.0.0` |
| `domain` | One of: `documents`, `technical`, `data`, `communication` |
| `policy` | `DOC_OPS_V1` (documents domain) or `TECH_OPS_V1` (technical domain) |
| `governance` | Always `MAKER_CHECKER_GASTI` |
| `agents.doer` | Always includes `claim_task`, `submit_task`, `log_event`, `hold_task` |
| `agents.reviewer` | Always includes `approve_task`, `reject_task` |
| Procedure body | Step 1 calls `claim_task` + `list_shared_files`; Step 4 calls `submit_task` |
| `hold_task` | Present for every possible missing-input scenario |
| `generate_report` | Present before submit |
| `actualQty` | Precisely defined in constraints section |
| File path | `server/src/skills/{name}/SKILL.md` |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (workflow descriptions, requirements, sample inputs/outputs).

If skill purpose is unclear:
```
hold_task({ reason: "Skill purpose unclear. Describe: what task the skill should perform, what the agent should do step-by-step, what inputs it needs from the user, and what output it should produce." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "LENS skill creation started",
  payload: { skillName: "[name]", domain: "[domain]" }})
```

### Step 2 — Write the LENS SKILL.md

Produce the complete SKILL.md using this exact structure:

```
---
name: [skill-name]
description: >
  This skill should be used when the user asks to "[trigger phrase 1]",
  "[trigger phrase 2]", "[trigger phrase 3]",
  or "[trigger phrase 4]".
version: 1.0.0
domain: [documents | technical | data | communication]
policy: [DOC_OPS_V1 | TECH_OPS_V1]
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

# [Skill Display Name] Skill

## Purpose

[2-3 sentences describing what the skill does and what it produces.]

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If [required input] is missing:
\`\`\`
hold_task({ reason: "[Precise message: what the user must upload or provide]" })
\`\`\`

Log:
\`\`\`
log_event({ eventType: "PROGRESS", message: "[skill] started",
  payload: { [key]: [value] }})
\`\`\`

### Step 2 — [Core Work Step]

[Actionable instructions. Tables, bullet points, or numbered steps.
Reference only LENS registry capabilities. No invented tools.]

### Step 3 — Generate Report

\`\`\`
generate_report("[primary input file]", "summary", "[skill name] — [subject]")
\`\`\`

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: [precise definition]
- `narration`: [what to include]
- `output`: complete output as markdown

## Review Procedure (REVIEWER)

Check:
1. [Verifiable check 1]
2. [Verifiable check 2]
3. [Verifiable check 3]

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints ([POLICY])

- [Constraint 1]
- `actualQty` = [precise definition]

## Tool Signatures

\`\`\`
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
\`\`\`
```

### Step 3 — Validate Against LENS Quality Checklist

Run every item in the LENS Skill Quality Checklist. Correct any failure before proceeding.

If a required registry capability was invented: replace it with the correct registry capability or remove it.

Log:
```
log_event({ eventType: "PROGRESS", message: "LENS skill validated",
  payload: { skillName: "[name]", checksPassed: 13, triggerPhrases: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[requirements file]", "summary", "LENS skill creation — [skill name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of trigger phrases in the new skill's description
- `narration`: skill name, domain, policy, capability count, trigger phrase count, deploy path
- `output`: complete SKILL.md content as markdown

## Review Procedure (REVIEWER)

Check:
1. All 13 quality checklist items pass
2. Only LENS registry capabilities are referenced
3. `hold_task` is present for missing-input scenario
4. `generate_report` called before `submit_task`
5. `actualQty` is defined in constraints section

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never reference capabilities outside the LENS registry.
- Trigger phrases must be in first-person quoted form.
- Deploy path is always `server/src/skills/{name}/SKILL.md`.
- `actualQty` = number of trigger phrases in the created skill's description.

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
