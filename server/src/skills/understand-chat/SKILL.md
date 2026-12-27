---
name: understand-chat
description: >
  This skill should be used when the user asks to "ask questions about the codebase",
  "explain how this code works", "answer questions about the project",
  "help me understand the code", "what does this component do",
  "how does X work in this system", "find where X is implemented",
  "trace how data flows through the system", "explain the dependency between X and Y",
  or "Q&A about a codebase".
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

# Codebase Q&A Skill

## Purpose

Answers specific questions about an uploaded codebase or knowledge graph by
reading only the relevant files and extracting targeted answers. Covers how
components work, where things are implemented, how data flows, and what
dependencies exist between parts of the system.

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Source Material

Call `claim_task`. Call `list_shared_files`.

Look for:
- A `knowledge-graph.json` file — pre-built knowledge graph (preferred)
- Source code files — read directly if no graph exists

If nothing useful is uploaded:
```
hold_task({ reason: "No source files or knowledge graph found. Upload code files or run the 'understand' skill first to build a knowledge graph." })
```

Log what's available:
```
log_event({ eventType: "PROGRESS", message: "Source material identified",
  payload: { hasKnowledgeGraph: [true/false], sourceFileCount: [N] }})
```

### Step 2 — Extract the Question

Read the question from the task description. Identify:
- **Subject**: what component, file, function, or concept is being asked about?
- **Question type**: How does X work? / Where is X defined? / What calls X? / What does X depend on? / How does data flow through X?

### Step 3 — Targeted Reading Strategy

**If a knowledge-graph.json exists:**

Call `read_shared_file("knowledge-graph.json")` and search for nodes relevant
to the question subject. Locate:
- Nodes matching the subject by name or summary
- Edges showing connections (imports, calls, depends_on, contains)
- Layer membership

Only read additional source files if the graph answer is insufficient.

**If only source files exist:**

Scan file names from `list_shared_files`. Call `read_shared_file` on:
1. Files whose name matches the question subject
2. Entry point / index files (to understand the routing/wiring)
3. One dependency up and one dependency down from the subject

Do not read every file — read only what is needed to answer the question.

Log the targeted reading:
```
log_event({ eventType: "PROGRESS", message: "Relevant files read",
  payload: { filesRead: ["[file1]", "[file2]"], questionType: "[how/where/what/flow]" }})
```

### Step 4 — Compose the Answer

Structure the answer based on question type:

**How does X work?**
```
## How [X] Works

### Role
[One sentence: what is this component's responsibility?]

### Inputs
[What does it receive — parameters, events, data structures?]

### Processing
[What does it do internally — key logic, decisions, transformations?]

### Outputs
[What does it return or emit?]

### Where to find it
`[file path]` — [line range or function name if known]
```

**Where is X defined/implemented?**
```
## Where [X] is Implemented

| Component | File | Notes |
|-----------|------|-------|
| [name] | [path] | [what it does there] |

**Entry point:** [how to reach it]
```

**What calls / depends on X?**
```
## Dependencies for [X]

### Called by / imported by:
- `[caller]` in `[file]` — [why it uses X]

### Depends on:
- `[dependency]` in `[file]` — [what it gets from it]
```

**How does data flow through X?**
```
## Data Flow — [X]

[Source] → [Step 1: transform/validate] → [Step 2] → [Destination]

### Details
| Step | Component | File | What happens |
|------|-----------|------|-------------|
| 1 | [name] | [path] | [description] |
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of questions answered (usually 1)
- `narration`: question subject, question type, files read, answer confidence (high/medium/low)
- `output`: the structured answer as markdown

## Review Procedure (REVIEWER)

Check:
1. The question is actually answered — not just described
2. File paths in the answer are real files from the shared folder
3. If confidence is low, this is stated explicitly
4. No fabricated relationships — only what was read from files

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never claim a component exists unless it appears in the uploaded files.
- If the answer is uncertain, state confidence explicitly: `[UNCERTAIN — inferred from limited files]`.
- If the question cannot be answered from uploaded material alone, say so in the answer and in the narration.
- Do not read more than 10 files per question — if more is needed, note it and ask the user to upload the missing files.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
