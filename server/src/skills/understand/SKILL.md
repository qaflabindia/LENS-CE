---
name: understand
description: >
  This skill should be used when the user asks to "analyse a codebase",
  "understand this project", "map the architecture", "produce a codebase overview",
  "document the system architecture", "analyse the code structure",
  "create an architecture map", "review the project structure",
  "build a knowledge graph of the codebase", or "produce a system knowledge map".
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

# Codebase Understanding Skill

## Purpose

Analyses source code files uploaded to the shared folder and produces a
comprehensive codebase knowledge map — covering architecture layers, key
components, relationships, and complexity. The output is a structured report
a developer or stakeholder can use to understand the system without reading
every file.

## Processing Procedure (DOER)

### Step 1 — Claim and Locate Files

Call `claim_task`. Call `list_shared_files` to discover what has been uploaded.

If no source files are found:
```
hold_task({ reason: "No source files found in shared folder. Upload code files, a zip archive, or a README before proceeding." })
```

Log the file inventory:
```
log_event({ eventType: "PROGRESS", message: "Source files identified",
  payload: { fileCount: [N], fileTypes: ["[ext1]", "[ext2]"] }})
```

### Step 2 — Read and Map Structure

Call `read_shared_file` on each uploaded file. Process in order:
1. README / docs first — establish project purpose and stated architecture
2. Package manifests (package.json, pyproject.toml, go.mod, pom.xml) — detect language/framework/deps
3. Entry point files (index, main, app, server) — understand boot sequence
4. Core business logic files — extract components and relationships
5. Config files — note environment and infrastructure boundaries

For each file, extract:
- **Component**: what does this file/module do?
- **Layer**: which architectural layer (Presentation / API / Service / Data / Infra / Config)?
- **Dependencies**: what does it import/depend on?
- **Complexity**: Simple / Moderate / Complex

Log progress after every 5 files:
```
log_event({ eventType: "PROGRESS", message: "Files analysed",
  payload: { filesRead: [N], layersFound: ["[layer1]"], componentsFound: [N] }})
```

### Step 3 — Build the Knowledge Map

Produce the structured knowledge map output:

```
# Codebase Knowledge Map — [Project Name]

## Project Overview
**Languages:** [list] | **Frameworks:** [list] | **Purpose:** [one sentence]

## Architecture Layers
| Layer | Description | Key Files |
|-------|-------------|-----------|
| Presentation | [what it does] | [files] |
| API | [what it does] | [files] |
| Service | [what it does] | [files] |
| Data | [what it does] | [files] |
| Infrastructure | [what it does] | [files] |

## Component Inventory
| Component | File | Layer | Purpose | Complexity | Key Dependencies |
|-----------|------|-------|---------|------------|-----------------|
| [name] | [path] | [layer] | [purpose] | [Simple/Moderate/Complex] | [deps] |

## Dependency Map
[Describe the key dependency flows: what calls what, what imports what]

## Key Relationships
- [Component A] → [Component B]: [relationship type]
- [Component A] → [Component C]: [relationship type]

## Complexity Hotspots
| File | Complexity | Why it's complex |
|------|------------|-----------------|
| [path] | Complex | [reason] |

## Recommended Learning Path
1. Start with: [entry point / README]
2. Then: [core service / business logic]
3. Then: [data layer / models]
4. Finally: [infrastructure / config]

## Open Questions
- [Any ambiguities or missing context that the team should document]
```

### Step 4 — Generate Report

Call `generate_report` on the primary source file for a formal summary:
```
generate_report("[main file]", "summary", "codebase architecture analysis")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of files analysed
- `narration`: project name, language/framework, layer count, component count, complexity hotspot count
- `output`: complete knowledge map as markdown

## Review Procedure (REVIEWER)

Check:
1. All uploaded files are accounted for (count matches `actualQty`)
2. Architecture layers are present with concrete file assignments
3. Complexity hotspots are identified with specific reasons
4. Dependency map is traceable — not vague
5. No fabricated components — all content derived from uploaded files

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never invent components or relationships not derivable from the uploaded files.
- If a file is binary or non-readable, log it and skip — do not guess its contents.
- If fewer than 3 files are uploaded, note the limited scope in the narration.
- `actualQty` = number of source files read (not total files in shared folder).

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
