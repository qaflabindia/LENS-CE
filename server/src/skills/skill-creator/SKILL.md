---
name: skill-creator
description: >
  This skill should be used when the user asks to "create a new skill",
  "add a new skill to LENS", "save this skill to the platform", "improve an existing skill",
  "update a skill procedure", "fix a skill", "patch a skill",
  "capture a workflow as a skill", "document a procedure as a skill",
  "make the agent better at X by creating a skill", "edit this skill",
  "register this skill with LENS", or "skill_manage".
version: 1.0.0
domain: platform
policy: PLATFORM_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - skills_list
      - skill_view
      - skill_manage
      - log_event
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Skill Creator Skill

## Purpose

Creates, improves, and maintains LENS domain skills using the `skill_manage`
capability. Used when a workflow should be captured as a reusable skill so that
LENS agents can follow it consistently for future tasks of the same type.

## What Makes a Good LENS Skill

Before creating, understand the quality bar:

**Required:**
- `name`: kebab-case, matches directory name
- `description`: third-person, explicit trigger phrases — this is the ONLY signal the agent uses to select the skill

**Description must be "pushy"** — it should list the exact phrases a user would say when this skill applies:
```yaml
description: >
  This skill should be used when the user asks to "phrase 1",
  "phrase 2", "phrase 3".
```

**Body structure (under 500 lines):**
1. Purpose — one paragraph stating what the skill produces and when
2. Procedure — numbered steps using only LENS capability names
3. Review procedure — what the REVIEWER checks
4. Constraints — hard rules (NEVER X, always Y)
5. Tool signatures — exact input/output contract for each capability used

**Capability names must come from the LENS registry:**
```
claim_task, submit_task, approve_task, reject_task, request_rework,
heartbeat, log_event, hold_task, submit_visual_evidence, delegate_steps,
skills_list, skill_view, skill_manage,
list_shared_files, read_shared_file, validate_file, generate_report
```

Never invent capability names. Never reference external tools (pandoc, Python, npm, etc.).

## Skill Creation Procedure (DOER)

### Step 1 — Claim the Task

Call `claim_task` immediately.

### Step 2 — Check for Existing Skills

Call `skills_list` to see what skills already exist.

If a skill already exists for this domain, load it with `skill_view` and assess:
- Is this a creation or an improvement task?
- What gaps does the existing skill have?

Log the finding:
```
log_event({ eventType: "PROGRESS", message: "Existing skills reviewed",
  payload: { existingSkillFound: [true/false], existingSkillName: "[name or null]", action: "create|patch|edit" }})
```

### Step 3 — Gather Requirements

Before writing, clarify:
1. **Domain**: what type of work does this skill cover? (payroll, calls, invoicing, etc.)
2. **Trigger**: what would a user say to invoke this skill? (at least 4 trigger phrases)
3. **Procedure**: what are the exact steps the DOER should follow?
4. **Capabilities needed**: which LENS capabilities are used at each step?
5. **Constraints**: what must NEVER be done? What are the hard rules?
6. **Review criteria**: how does the REVIEWER know the work is correct?

Log requirements:
```
log_event({ eventType: "PROGRESS", message: "Skill requirements captured",
  payload: { domain: "[domain]", triggerCount: [N], stepCount: [N], capabilitiesNeeded: ["..."] }})
```

### Step 4 — Draft the Skill

Compose the full SKILL.md content following this exact template:

```markdown
---
name: [kebab-case-name]
description: >
  This skill should be used when the user asks to "[phrase 1]",
  "[phrase 2]", "[phrase 3]", "[phrase 4]".
version: 1.0.0
domain: [domain]
policy: [POLICY_NAME]
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - [capability_name]
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# [Skill Title]

## Purpose
[One paragraph: what this skill produces and when it applies]

## Processing Procedure (DOER)

### Step 1 — Claim the Task
Call `claim_task` immediately.

### Step 2 — [Next Step Title]
[Instructions using only registered LENS capability names]

[...additional steps...]

### Step N — Submit
Call `submit_task` with:
- `actualHours`: ...
- `actualQty`: ...
- `narration`: ...
- `output`: ...

## Review Procedure (REVIEWER)
[Checklist of what the reviewer verifies]

## Constraints ([POLICY_NAME])
[Hard rules — NEVER X, always Y]

## Tool Signatures
[Exact input/output for each capability used]
```

### Step 5 — Self-Review Before Creating

Before calling `skill_manage`, check:

| Check | Pass? |
|-------|-------|
| `description` has ≥4 trigger phrases in first-person quoted form | |
| All capability names are from the registered LENS list | |
| Every step calls a capability (no phantom tool calls) | |
| `hold_task` is used for any blocking condition | |
| Review procedure has ≥3 concrete checks | |
| Constraints section has at least one NEVER rule | |
| Body is under 500 lines | |

If any check fails, fix the draft before proceeding.

### Step 6 — Create or Update the Skill

**To create a new skill:**
```
skill_manage({ action: "create", name: "[skill-name]", content: "[full SKILL.md text]" })
```

**To patch an existing skill (targeted edit):**
```
skill_manage({ action: "patch", name: "[skill-name]",
  old_string: "[exact text to replace]",
  new_string: "[replacement text]" })
```

**To fully rewrite an existing skill:**
```
skill_manage({ action: "edit", name: "[skill-name]", content: "[full updated SKILL.md text]" })
```

Log the outcome:
```
log_event({ eventType: "PROGRESS", message: "Skill created/updated",
  payload: { skillName: "[name]", action: "[create|patch|edit]", lineCount: [N] }})
```

### Step 7 — Verify

Call `skill_view` with the skill name to confirm it was saved correctly.
Verify the frontmatter parsed (name and description are present).

### Step 8 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of skills created or modified
- `narration`: skill name(s), action taken (create/patch/edit), trigger phrase count, capability count, line count
- `output`: the complete SKILL.md content that was saved

## Review Procedure (REVIEWER)

Check:
1. `description` contains quoted trigger phrases in first-person form
2. All capability names in frontmatter match the LENS registry
3. Procedure steps reference only registered capabilities
4. `hold_task` is present for any blocking condition
5. Review procedure has concrete, verifiable checks
6. `skill_view` confirmed the skill saved correctly (stated in narration)

On approval → `approve_task`. On rejection → `reject_task` with specific feedback on which quality check failed.

## Improvement Methodology

When patching an existing skill, diagnose the root cause before editing:

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| Agent doesn't use the skill | `description` trigger phrases don't match actual user language | Add more trigger phrases |
| Agent skips steps | Steps are ambiguous or conditional branches are missing | Add explicit branching rules |
| Agent uses wrong capability names | Capability names in body don't match registry | Replace with registered names |
| Agent submits incomplete work | `submit_task` criteria are vague | Make narration/output requirements explicit |
| Reviewer keeps rejecting | Review procedure is too vague | Add specific, measurable review checks |

## Constraints (PLATFORM_V1)

- Never create a skill that duplicates an existing skill's trigger phrases — check `skills_list` first.
- Never invent capability names — only use names from the LENS capability registry.
- Never write a skill body that references external tools (Python, npm, shell commands, etc.).
- Never leave `description` vague — it must contain explicit trigger phrases.
- Always verify the skill saved correctly with `skill_view` before submitting.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

skills_list()
  → { skills: [{ name, description, version }] }

skill_view(name: string)
  → { name, description, content: string }

skill_manage(action: 'create'|'patch'|'edit'|'delete', name: string, content?: string, old_string?: string, new_string?: string)
  → { ok: boolean, name: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
