---
name: update-docs
description: >
  This skill should be used when the user asks to "update the documentation",
  "update the README for these changes", "rewrite the docs to reflect these changes",
  "update the API docs", "document this new feature", "update docs from this diff",
  "sync the docs with the code", "write documentation for this module",
  "update the changelog", "add documentation for this function",
  "add a changelog entry", "update the contributing guide",
  or "produce documentation for this specific module or endpoint".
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

# Update Docs Skill

## Purpose

Reads uploaded source code, diff files, and existing documentation, then
produces updated or newly generated documentation as markdown. Covers
README updates, API reference generation, changelog entries, module docs,
and inline comment documentation. Output is ready-to-commit markdown.

## Operation Modes

| Mode | Trigger signal | Input |
|------|---------------|-------|
| UPDATE | "update docs", "sync with code", "reflect these changes" | Existing doc + code or diff |
| GENERATE | "generate docs", "document this", "write docs for" | Source code only |
| CHANGELOG | "update changelog", "add changelog entry" | Diff or description of changes |
| API_REFERENCE | "update API docs", "document this endpoint", "API reference" | Route/controller code |
| README | "update README", "rewrite README" | Source code + existing README |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files:
- Existing documentation files (`.md`, `.txt`, `.rst`) → current doc state
- Source code files (`.ts`, `.py`, `.go`, etc.) → what needs to be documented
- Diff / patch files (`.diff`, `.patch`) → what changed
- Config files → API configuration, routes

For structured data files, also call `validate_file`.

If no files and no content in task description:
```
hold_task({ reason: "No files provided. Upload existing documentation, source code files, or a diff to proceed." })
```

Determine mode from task signal and files present.

Log:
```
log_event({ eventType: "PROGRESS", message: "Doc update task assessed",
  payload: { mode: "[mode]", sourceFiles: [N], existingDocs: [N], hasDiff: [true/false] }})
```

### Step 2 — Produce Documentation

**UPDATE mode:**
Read the existing doc and the new code/diff. Produce the updated version
with a change summary:

```
## Updated: [document name]
**Changes applied:** [N] | **Sections updated:** [section names]

### Change summary
| Section | Change type | What changed |
|---------|------------|-------------|
| [section] | Added / Updated / Removed | [what] |

---

[Full updated document content]
```

**GENERATE mode:**
Produce documentation from scratch based on the source code:

```
## [Module / Package Name]

[One paragraph: what this module does and when to use it]

### API / Interface

#### [FunctionName / ClassName]
**Purpose:** [what it does]
**Parameters:**
| Name | Type | Required | Description |
|------|------|---------|-------------|
| [param] | [type] | Yes / No | [description] |

**Returns:** [type] — [description]

**Example:**
\`\`\`[language]
[usage example]
\`\`\`

---
```

**CHANGELOG entry:**
```
## [Version or Date] — [release label if known]

### Added
- [New feature or capability]

### Changed
- [Modified behaviour]

### Fixed
- [Bug fixed]

### Removed
- [Deprecated or removed item]
```

**API_REFERENCE:**
```
## API Reference — [Service / Module]

### [METHOD] [/path]
**Purpose:** [what this endpoint does]
**Auth required:** Yes / No
**Rate limited:** Yes / No

**Request:**
| Parameter | In | Type | Required | Description |
|-----------|-----|------|---------|-------------|
| [param] | body/query/path | [type] | Yes/No | [description] |

**Response (200):**
\`\`\`json
{
  "[field]": "[type — description]"
}
\`\`\`

**Error responses:**
| Code | Condition |
|------|-----------|
| 400 | [when] |
| 401 | [when] |
| 404 | [when] |
```

**README update:**
Follow standard README structure:
```
# [Project Name]
[One-line description]

## Overview
[What it is and why it exists — 2–3 sentences]

## Getting Started
[Minimal setup steps — only what is in the source/config files]

## Usage
[Key usage examples]

## Configuration
[Environment variables or config options]

## Contributing
[Contribution guide if relevant]
```

Log after producing output:
```
log_event({ eventType: "PROGRESS", message: "Documentation produced",
  payload: { mode: "[mode]", sectionsProduced: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[primary source file]", "summary", "documentation update — [mode]: [module/file]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of sections or files documented
- `narration`: mode, files read, sections produced, key changes documented, any gaps noted
- `output`: complete documentation as markdown

## Review Procedure (REVIEWER)

Check:
1. All functions/endpoints in the source files have corresponding doc entries
2. Examples are correct relative to the source code
3. Changelog entries follow keep-a-changelog format (Added/Changed/Fixed/Removed)
4. No documentation for removed code — if code is removed, doc entry is removed too
5. `[REQUIRES: ...]` placeholders used where information is genuinely missing

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never document behaviour that is not present in the uploaded source code.
- Use `[REQUIRES: ...]` inline when a section cannot be completed without missing information.
- Never invent parameter descriptions — derive from code, types, and variable names.
- `actualQty` = number of distinct sections or files documented.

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
