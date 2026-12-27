---
name: diagram-maker
description: >
  This skill should be used when the user asks to "create a diagram",
  "generate an architecture diagram", "draw a flowchart for this",
  "produce a sequence diagram", "create an ER diagram",
  "generate a system diagram", "diagram this workflow",
  "produce a Mermaid diagram", "create a PlantUML diagram",
  "visualize this architecture", "diagram these components",
  "draw a data flow diagram", "create a class diagram",
  or "produce a diagram from this description or document".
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

# Diagram Maker Skill

## Purpose

Produces architecture, flow, sequence, and data diagrams as Mermaid or PlantUML
source code from uploaded documentation, code files, or task descriptions.
Output is diagram source text — renderable in any Mermaid/PlantUML-compatible tool.

## Diagram Type Reference

| Diagram type | Use when | Syntax |
|-------------|---------|--------|
| Flowchart | Decision flows, process steps, branching logic | Mermaid `flowchart` |
| Sequence | Service-to-service calls, API interactions, protocol flows | Mermaid `sequenceDiagram` |
| Architecture (C4) | System components, containers, deployment | Mermaid `C4Context` / `C4Container` |
| ER diagram | Database schema, entity relationships | Mermaid `erDiagram` |
| Class diagram | Object model, interfaces, inheritance | Mermaid `classDiagram` |
| State machine | States and transitions | Mermaid `stateDiagram-v2` |
| Timeline | Project phases, milestones | Mermaid `timeline` |
| Network / deployment | Infra topology | PlantUML deployment |
| Use case | Actor-system interactions | PlantUML usecase |

Default to **Mermaid** unless PlantUML is explicitly requested or the diagram type
requires it.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`:
- Code files → extract components, classes, functions, imports
- Schema files → extract entities and relationships
- Architecture docs → extract services, dependencies, flows
- Existing diagrams (`.puml`, `.mmd`) → read as source for editing

If no files and task description is sufficient (e.g. "diagram this 3-tier flow"):
proceed with task description content.

If neither files nor sufficient description:
```
hold_task({ reason: "Not enough information to produce a diagram. Upload source code, a schema file, an architecture document, or describe the components and their relationships in the task description." })
```

Determine:
- **Diagram type** — from task signal or content type
- **Diagram format** — Mermaid (default) or PlantUML
- **Scope** — what components/entities to include

Log:
```
log_event({ eventType: "PROGRESS", message: "Diagram inputs assessed",
  payload: { diagramType: "[type]", format: "mermaid|plantuml", sourceFiles: [N] }})
```

### Step 2 — Produce the Diagram

Output the diagram source with a brief legend:

```
## Diagram — [Title]
**Type:** [diagram type] | **Format:** Mermaid / PlantUML
**Scope:** [what this diagram shows]

\`\`\`mermaid
[diagram source code]
\`\`\`

### Component Legend
| Symbol / label | Meaning |
|---------------|---------|
| [label] | [what it represents] |

### Notes
- [Any simplifications made — components omitted, relationships collapsed]
- [Assumptions where source material was ambiguous]
```

If multiple diagrams are produced (e.g. overview + detail):
```
## Diagram 1 — [High-level overview]
...

## Diagram 2 — [Detail: [subsystem]]
...
```

**Mermaid syntax reminders:**
- Node IDs must not contain spaces — use `camelCase` or `snake_case`
- Edge labels use `-- label -->` or `-- label -->`
- Sub-graphs use `subgraph name ... end`
- Always test for syntax correctness by reviewing bracket/arrow pairing

**PlantUML reminders:**
- Wrap in `@startuml` / `@enduml`
- Use `skinparam` for styling
- `package` for grouping, `component` for boxes

Log:
```
log_event({ eventType: "PROGRESS", message: "Diagram produced",
  payload: { diagramType: "[type]", nodeCount: [N], edgeCount: [N] }})
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of diagrams produced
- `narration`: diagram types, format (Mermaid/PlantUML), components included, scope, any simplifications
- `output`: all diagram source code and legends as markdown

## Review Procedure (REVIEWER)

Check:
1. Diagram type matches the task request
2. Mermaid/PlantUML syntax is structurally correct (balanced brackets, valid arrow types)
3. Component legend is present for non-trivial diagrams
4. Assumptions and simplifications are noted
5. No fabricated components — all elements derived from uploaded files or task description

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Output is diagram source text only — never claim the diagram has been rendered or exported.
- Never invent components not present in the source material or task description.
- If source material is too large to diagram fully, scope to the most important subsystem and note the omission.
- `actualQty` = number of distinct diagrams produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
