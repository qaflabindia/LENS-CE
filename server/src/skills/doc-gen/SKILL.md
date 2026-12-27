---
name: doc-gen
description: >
  This skill should be used when the user asks to "generate full documentation",
  "create documentation for this project", "generate a documentation suite",
  "produce project documentation from scratch", "create the docs for this codebase",
  "generate a README and API reference", "build the documentation for this module",
  "produce complete documentation for this package", "create project docs from this code",
  "generate documentation including README and guides",
  or "build a full documentation set for this project".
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

# Documentation Generation Skill

## Purpose

Generates a complete documentation suite for a project or module from uploaded
source code. Produces: README, API reference, usage guide, and contributing
guide — as a coordinated set, not just individual files. Distinct from
`update-docs` (which updates existing docs) and `api-docs` (which generates
OpenAPI YAML); this skill produces the full human-readable documentation set.

## Documentation Suite Structure

| Document | Purpose | Always included |
|---------|---------|----------------|
| README.md | Project overview, quick start, features | Yes |
| API Reference | Public function/endpoint reference | Yes if code has public interfaces |
| Usage Guide | How to use the project with worked examples | Yes |
| Configuration Reference | All config options / env vars | If config present |
| Contributing Guide | How to contribute, run tests, submit PRs | Yes for libraries/OSS |
| Architecture Overview | How the system is organized | For complex projects |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

Look for:
- Source code (entry point, main module, route files)
- Configuration files (`.env.example`, `config.*`)
- Test files → derive usage examples
- Existing partial docs (to integrate, not overwrite)
- Package manifest (name, version, description, scripts)

If no code files:
```
hold_task({ reason: "No source code provided. Upload the project's source files, entry point, or package manifest to generate documentation." })
```

Determine:
- Project name and type (library / service / CLI tool / framework)
- Primary language
- Public API surface (exported functions, endpoints, CLI commands)

Log:
```
log_event({ eventType: "PROGRESS", message: "Codebase assessed for documentation",
  payload: { projectType: "[type]", language: "[lang]", publicAPISurface: [N], files: [N] }})
```

### Step 2 — Generate Each Document

Produce each document section by section. Use `[REQUIRES: ...]` for anything
that cannot be derived from the uploaded code.

**README.md:**
```markdown
# [Project Name]
[One-line description from package manifest or task description]

## Overview
[What this project does and why it exists — 2–3 sentences]

## Features
- [Feature 1]
- [Feature 2]
- [Feature 3]

## Quick Start
\`\`\`[language]
[Minimal setup and first-use example derived from code]
\`\`\`

## Installation
\`\`\`
[Install command from package manifest scripts]
\`\`\`

## Documentation
- [API Reference](#api-reference)
- [Usage Guide](#usage-guide)
- [Configuration](#configuration)
- [Contributing](#contributing)

## License
[From package manifest or "[REQUIRES: license information]"]
```

**API Reference:**
For each exported function, class, or endpoint:
```markdown
### [FunctionName / ClassName / ENDPOINT]
**Purpose:** [what it does]
**Parameters / Arguments:**
| Name | Type | Required | Default | Description |
|------|------|---------|---------|-------------|
| [name] | [type] | Yes/No | [default] | [description] |

**Returns:** [type] — [description]

**Example:**
\`\`\`[language]
[usage example derived from tests or code]
\`\`\`
```

**Usage Guide:**
```markdown
## Usage Guide

### [Task 1: most common use case]
[Step-by-step walkthrough with code examples]

### [Task 2: second most common use case]
[Walkthrough]
```

**Configuration Reference:**
```markdown
## Configuration

| Variable / Key | Type | Default | Description |
|---------------|------|---------|-------------|
| [variable] | [type] | [default] | [description] |
```

**Contributing Guide:**
```markdown
## Contributing

### Development setup
\`\`\`
[setup commands from scripts or Makefile]
\`\`\`

### Running tests
\`\`\`
[test command]
\`\`\`

### Submitting changes
[PR process based on project structure]
```

Log each document as it is produced:
```
log_event({ eventType: "PROGRESS", message: "Document generated",
  payload: { document: "README|API Reference|Usage Guide|...", wordCount: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary source file]", "both", "documentation generation — [project name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of documentation files produced
- `narration`: project name, language, documents produced, public API entries documented, gaps noted
- `output`: complete documentation suite as markdown

## Review Procedure (REVIEWER)

Check:
1. README quick-start example is derived from code — not invented
2. All exported functions / endpoints have API reference entries
3. Configuration reference lists all env vars found in the code
4. `[REQUIRES: ...]` markers present where information was unavailable
5. No duplicate content across documents

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never invent function signatures, commands, or config keys not present in code.
- Usage examples must be derivable from tests or actual usage in the code.
- `actualQty` = number of distinct documentation files produced.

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
