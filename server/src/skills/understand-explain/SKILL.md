---
name: understand-explain
description: >
  This skill should be used when the user asks to "explain this file",
  "explain this function", "explain how this module works",
  "give me a deep dive on this component", "explain this class",
  "what does this code do", "explain this piece of code in detail",
  "walk me through this file", "explain the logic in this function",
  or "deep-dive explanation of a specific code component".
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

# Code Explanation Skill

## Purpose

Produces a deep-dive explanation of a specific uploaded file, function, class,
or module. Explains what the component does, how it works internally, what it
depends on, what calls it, and where it fits in the overall system. Written
for a reader who may not know the programming language — clear, concrete, no
hand-waving.

## Processing Procedure (DOER)

### Step 1 — Claim and Identify the Target

Call `claim_task`. Read the task description to identify:
- **Target**: which file, function, or class is to be explained?
- **Depth**: is this a high-level overview or a line-by-line walkthrough?
- **Audience**: is the reader technical or non-technical?

Call `list_shared_files`. Check for:
- The target file itself
- `knowledge-graph.json` (provides context about connections)
- Related files referenced by the target

If the target file is not uploaded:
```
hold_task({ reason: "Target file not found in shared folder. Upload [filename] to proceed." })
```

### Step 2 — Read the Target

Call `read_shared_file` on the target file. Read completely.

If a `knowledge-graph.json` is also available:
- Find the node for this file
- Extract its `summary`, `complexity`, `tags`, layer membership
- Extract its edges: what imports this? What does it import? What calls it?

Log:
```
log_event({ eventType: "PROGRESS", message: "Target file read",
  payload: { filename: "[name]", linesOfCode: [N], hasGraphContext: [true/false] }})
```

### Step 3 — Read Context Files (if needed)

For a complete explanation, read up to 3 dependency files:
- Files this target imports (to explain what it uses)
- Files that import this target (to explain what uses it)

Do not read more than 3 additional files without logging justification.

### Step 4 — Produce the Explanation

Structure based on what is being explained:

**File / Module explanation:**
```
# Explanation: [filename]

## Role in the System
[One paragraph: what does this file's responsibility in the overall architecture?
Which layer does it belong to? Why does it exist?]

## What It Does
[Plain English description of the file's purpose and behaviour]

## Internal Structure
| Section / Function | Lines | Purpose |
|-------------------|-------|---------|
| [import block] | 1–15 | Pulls in [X] for [reason] |
| [function name] | 20–45 | [what it does] |
| [class/interface] | 50–80 | [what it represents] |

## Key Logic Walkthrough
[Step-by-step explanation of the most important logic in the file.
Use numbered steps for sequential logic; bullets for parallel branches.
Quote specific identifiers (function names, variable names) exactly as they appear.]

### [Function / Method Name]
**Inputs:** [parameters and their meaning]
**What it does:** [plain English]
**Output / return:** [what it returns and why]

## Dependencies
| Imported from | What is used | Why |
|--------------|-------------|-----|
| [module] | [function/class name] | [reason] |

## Who Uses This
| Caller / Importer | Why they need it |
|-------------------|-----------------|
| [file] | [reason] |

## Data Flow
[Input] → [this file / function] → [Output]

## Edge Cases and Gotchas
- [Any non-obvious behaviour, side effects, or things that would surprise a reader]

## Summary for a Non-Technical Reader
[2–3 sentences in plain language describing what this component does
without any technical terminology]
```

**Function / method explanation (when a specific function is asked about):**
```
# Explanation: [function name] in [filename]

## What This Function Does
[One sentence: its single responsibility]

## Inputs
| Parameter | Type | Meaning |
|-----------|------|---------|
| [name] | [type] | [what it represents in the domain] |

## Step-by-Step Logic
1. [First thing it does]
2. [Second thing]
3. [Decision point: if X then Y, else Z]
4. [Return / output]

## Output
[What it returns, emits, or mutates — and why]

## When Is This Called?
[Which other functions or events trigger this]

## What Could Go Wrong
[Edge cases, error conditions, or surprising behaviours]
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of files explained (usually 1)
- `narration`: target filename, function/class if applicable, audience level, context files read
- `output`: complete explanation as markdown

## Review Procedure (REVIEWER)

Check:
1. The target is fully explained — not just described at a high level
2. The walkthrough covers the key logic, not just the easy parts
3. Data flow is shown explicitly — inputs and outputs are clear
4. A non-technical reader could understand the "Summary" section
5. No fabricated behaviour — all claims traceable to the uploaded code

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never paraphrase vaguely — quote actual function names, variable names, and types from the code.
- If logic is genuinely ambiguous, say so explicitly rather than inventing an explanation.
- If the function has side effects (writes to DB, mutates global state, emits events), always call these out.
- `actualQty` = number of distinct components (files, functions, or classes) explained.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
