---
name: understand-diff
description: >
  This skill should be used when the user asks to "understand what changed in this diff",
  "analyse a pull request", "review what this PR changes", "explain the impact of these changes",
  "analyse a git diff", "what components are affected by this change",
  "review a patch file", "assess the risk of this change",
  "what broke in this diff", or "analyse code changes".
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

# Diff Analysis Skill

## Purpose

Analyses an uploaded diff, patch file, or PR description to produce a
structured change impact report — identifying what changed, which components
are affected, which architectural layers are touched, and what risks the change
introduces. Works with or without a pre-built knowledge graph.

## Input File Types

| File type | How to upload | Notes |
|-----------|---------------|-------|
| `.diff` / `.patch` | Upload directly | Standard unified diff format |
| PR description (`.md` or `.txt`) | Upload as text file | Summarise the PR body |
| Changed source files | Upload individually | Agent diffs against context |
| `knowledge-graph.json` | Upload alongside diff | Enables richer impact analysis |

## Processing Procedure (DOER)

### Step 1 — Claim and Locate Files

Call `claim_task`. Call `list_shared_files`.

Identify:
- The diff/patch file (`.diff`, `.patch`, or a text file describing changes)
- Optionally: `knowledge-graph.json` for architectural context
- Optionally: source files referenced in the diff

If no diff file is found:
```
hold_task({ reason: "No diff or patch file found. Upload a .diff, .patch, or PR description file." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Diff files identified",
  payload: { diffFile: "[name]", hasKnowledgeGraph: [true/false] }})
```

### Step 2 — Parse the Diff

Call `read_shared_file` on the diff file. Extract:
- **Changed files list**: every file path that appears with `+++` / `---` markers
- **Change type per file**: Added / Modified / Deleted / Renamed
- **Hunk summary per file**: what was added (lines with `+`), what was removed (lines with `-`)
- **Change size per file**: number of added / removed lines

Log the parsed diff:
```
log_event({ eventType: "PROGRESS", message: "Diff parsed",
  payload: { changedFiles: [N], addedLines: [N], removedLines: [N], changeTypes: { added: N, modified: N, deleted: N } }})
```

### Step 3 — Enrich with Architectural Context

**If knowledge-graph.json is available:**
Call `read_shared_file("knowledge-graph.json")`. For each changed file:
- Find the corresponding node (by `filePath`)
- Read its `summary`, `complexity`, `tags`, `layer`
- Find 1-hop edges: what calls this file? What does it import?

**If no knowledge graph:**
Read each changed source file (if uploaded) to infer:
- What the file's role is (service, controller, model, utility, config, test)
- What it imports (top-level import statements)
- What it exports or exposes

### Step 4 — Produce the Impact Report

```
# Change Impact Analysis

## Summary
**Diff source:** [filename] | **Changed files:** [N] | **Total changes:** +[N] / -[N] lines

---

## Changed Components
| File | Change type | Lines +/- | Role | Complexity |
|------|------------|-----------|------|------------|
| [path] | Modified | +12 / -4 | [service/controller/model/...] | [Simple/Moderate/Complex] |

---

## Affected Layers
| Layer | Files changed | Notes |
|-------|--------------|-------|
| [layer] | [N] | [observation about the change in this layer] |

---

## Blast Radius
**Direct changes:** [N] components
**Potential downstream impact:** [N] components that call or import changed files

| Affected component | Reason for impact | Risk |
|-------------------|-------------------|------|
| [name] in [file] | imports changed module | Medium |

---

## Risk Assessment
| Factor | Value | Risk level |
|--------|-------|------------|
| Files changed | [N] | Low / Medium / High |
| Layers touched | [N] | Low / Medium / High |
| Complex files changed | [N] | Low / Medium / High |
| Deletions (breaking changes) | [N] lines removed | Low / Medium / High |
| Test files in diff | Yes / No | — |

**Overall risk:** [Low / Medium / High]
**Reason:** [one sentence justification]

---

## What to Review Carefully
- [Specific file or function]: [why it needs attention]
- [Specific file or function]: [why it needs attention]

---

## Missing Test Coverage
[List changed files with no corresponding test file in the diff, if identifiable]
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of changed files analysed
- `narration`: diff source, files changed, layers touched, overall risk rating, top risk factor
- `output`: complete impact analysis report as markdown

## Review Procedure (REVIEWER)

Check:
1. All changed files from the diff are accounted for in the report
2. Blast radius is derived from actual edges or imports — not estimated vaguely
3. Risk assessment has a justified rating (not defaulted to "Medium" without reason)
4. "What to review carefully" section is specific — not generic advice
5. Missing test coverage is noted where identifiable

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never assess risk without evidence — base risk level on concrete factors (file count, complexity, deletions).
- If the knowledge graph is stale (different `gitCommitHash` than the diff), note this as a limitation.
- `actualQty` = number of changed files in the diff (not lines).
- If a changed file is not in the knowledge graph, note it as `[not in graph — new file or graph outdated]`.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
