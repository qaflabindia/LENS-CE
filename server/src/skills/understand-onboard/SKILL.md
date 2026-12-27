---
name: understand-onboard
description: >
  This skill should be used when the user asks to "create an onboarding guide",
  "write a getting started guide for new developers", "produce a developer onboarding document",
  "help new team members understand the codebase", "generate a new joiner guide",
  "create a project onboarding document", "write a codebase walkthrough for new hires",
  "produce an engineering onboarding guide", "document the project for new team members",
  or "create an onboarding guide from the codebase".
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

# Developer Onboarding Guide Skill

## Purpose

Generates a comprehensive developer onboarding guide from uploaded source files,
README, or a pre-built knowledge graph. The guide covers project purpose,
architecture, setup, key concepts, complexity hotspots, and a recommended
learning path — giving a new team member everything they need to become
productive in the codebase.

## Processing Procedure (DOER)

### Step 1 — Claim and Locate Files

Call `claim_task`. Call `list_shared_files`.

Priority sources:
1. `knowledge-graph.json` — most efficient; contains pre-analysed structure
2. `README.md` / `CONTRIBUTING.md` / `docs/` files — project documentation
3. Source code files — for inferring structure directly

If nothing is uploaded:
```
hold_task({ reason: "No files found. Upload source code, README, or a knowledge-graph.json file." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Onboarding source files identified",
  payload: { hasKnowledgeGraph: [true/false], hasReadme: [true/false], sourceFileCount: [N] }})
```

### Step 2 — Extract Project Context

**Read README and docs first:**
Call `read_shared_file("README.md")` and any `CONTRIBUTING.md` or setup docs.
Extract:
- Project name and one-line purpose
- Intended audience / use case
- Any stated architecture or design principles
- Setup / installation steps if present

**Read knowledge graph or source files:**
If `knowledge-graph.json` exists, extract:
- Project name, languages, frameworks
- Layer definitions and their descriptions
- File-level nodes (type=file, config, document, service) with summaries and complexity
- Tour steps (recommended learning path)
- High-complexity nodes (complexity = "complex")

If source files only:
Read up to 10 key files (entry points, main services, models, config) and infer layers.

Log:
```
log_event({ eventType: "PROGRESS", message: "Project context extracted",
  payload: { layers: [N], components: [N], complexityHotspots: [N] }})
```

### Step 3 — Produce the Onboarding Guide

```
# Developer Onboarding Guide — [Project Name]
**Version:** [from package.json or knowledge graph] | **Prepared:** [date]
**Languages:** [list] | **Frameworks:** [list]

---

## 1. What Is This Project?

[2–3 sentences: what does this system do, who uses it, and why does it exist?
Written for someone who has never seen it before.]

---

## 2. Getting Started

### Prerequisites
- [Language runtime and version]
- [Package manager]
- [Other tools required]

### Setup Steps
[Extract from README if present. If not present, note: "Setup instructions not documented — ask the team."]

1. [Step 1]
2. [Step 2]
3. [Step 3: how to run the project]

### Verify Your Setup
[How to confirm the project is running correctly — test command, expected output, URL]

---

## 3. Architecture Overview

[One paragraph describing the high-level structure of the system.]

### Layers
| Layer | What it does | Key files |
|-------|-------------|-----------|
| [layer name] | [description] | [file1, file2] |

### Architecture Diagram (text)
```
[Request] → [Presentation Layer] → [API Layer] → [Service Layer] → [Data Layer]
                                                         ↓
                                               [External Services]
```

---

## 4. Key Concepts

[List 5–10 domain or technical concepts a new developer must understand.
For each: what it is, why it matters, where to find it in the code.]

| Concept | What it is | Where to find it |
|---------|-----------|-----------------|
| [name] | [plain English explanation] | [file or layer] |

---

## 5. Guided Learning Path

[Recommended order for exploring the codebase, derived from the knowledge graph
tour or logical entry-point-first ordering.]

| Step | What to read | Why |
|------|-------------|-----|
| 1 | [README / entry point] | Understand the project's purpose |
| 2 | [Core service / main file] | See how the system is wired together |
| 3 | [Data layer / models] | Understand the data structures |
| 4 | [Business logic layer] | Understand the core rules |
| 5 | [Config / infrastructure] | Understand deployment and environment |

---

## 6. File Map

### Most Important Files
| File | Layer | What it does |
|------|-------|-------------|
| [path] | [layer] | [one-line purpose] |

### Complete File Inventory
[Only include if < 30 files; otherwise summarise by layer]

---

## 7. Complexity Hotspots

These files or components are the most complex in the codebase.
Approach them only after understanding the simpler parts.

| File | Why it's complex | Recommended prerequisite reading |
|------|-----------------|----------------------------------|
| [path] | [reason] | [simpler file to read first] |

---

## 8. Common Pitfalls

[Any non-obvious gotchas, conventions, or mistakes that new developers
commonly make — derived from code comments, README warnings, or patterns seen
in the code.]

- **[Pitfall 1]:** [what happens and how to avoid it]
- **[Pitfall 2]:** [what happens and how to avoid it]

---

## 9. Where to Get Help

[If mentioned in README or CONTRIBUTING — otherwise note "Not documented."]
- [Slack / Teams channel]
- [Internal wiki or Confluence]
- [Who owns which area]

---

## 10. Next Steps

After reading this guide:
1. Run the test suite to see the system working: `[test command]`
2. Read [specific file] to understand [key concept]
3. Try making [a small change] to get comfortable with [workflow]
```

### Step 4 — Generate Report

Call `generate_report` on the README or knowledge graph file:
```
generate_report("[README.md or knowledge-graph.json]", "both", "developer onboarding guide")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of files read to produce the guide
- `narration`: project name, languages, layer count, complexity hotspot count, guide section count, word count estimate
- `output`: complete onboarding guide as markdown

## Review Procedure (REVIEWER)

Check:
1. Sections 1–5 are all present and populated (not just headers with no content)
2. Setup steps are present or explicitly noted as "not documented"
3. At least 5 key concepts are documented
4. Complexity hotspots section has specific files (not vague)
5. Guide reads coherently for someone who knows nothing about the project

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never invent setup steps — only include steps derivable from README or package manifests.
- If a section cannot be populated from uploaded files, leave the section header and note: `[Information not available in uploaded files — ask the team to provide.]`
- Complexity hotspots must reference actual files, not generic advice like "the database layer is complex".
- `actualQty` = number of files read (not sections in the guide).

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
