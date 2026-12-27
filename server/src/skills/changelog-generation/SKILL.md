---
name: changelog-generation
description: >
  This skill should be used when the user asks to "generate a changelog",
  "produce a changelog from these commits", "write release notes",
  "create a CHANGELOG entry", "generate a changelog from this diff",
  "produce release notes from these PRs", "write a changelog for this release",
  "generate changelog from git log", "create a version changelog",
  "summarise these changes as a changelog", "draft the release notes",
  or "produce a keep-a-changelog formatted entry".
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

# Changelog Generation Skill

## Purpose

Generates a structured changelog or release notes from uploaded commit logs,
diff files, PR lists, or plain descriptions of changes. Follows
[keep-a-changelog](https://keepachangelog.com) conventions by default.
Produces output ready to prepend to an existing `CHANGELOG.md`.

## Output Format Reference

| Format | When to use |
|--------|------------|
| Keep-a-Changelog | Default — `## [version] — date` with Added/Changed/Fixed/Removed |
| Conventional commits summary | Input is conventional commit messages (`feat:`, `fix:`, `chore:`) |
| Release notes (prose) | User asks for "release notes" — readable narrative, not just bullets |
| GitHub release body | User asks for "GitHub release" — markdown with highlights + full list |

## Change Type Classification

| Change type | Keep-a-changelog section | Conventional commit prefix |
|------------|--------------------------|---------------------------|
| New feature | Added | `feat:` |
| Bug fix | Fixed | `fix:` |
| Breaking change | Changed | `feat!:` or `BREAKING CHANGE:` |
| Deprecation | Deprecated | `deprecate:` |
| Removal | Removed | `remove:` |
| Security fix | Security | `security:` |
| Refactor / internal | Changed | `refactor:`, `chore:`, `build:` |
| Documentation | Changed | `docs:` |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files with `read_shared_file`:
- Git log output (`.txt`) — lines like `abc1234 feat: add user export`
- Diff files (`.diff`, `.patch`) — infer changes from file names and hunks
- PR list (CSV or JSON) — titles become change entries
- Existing `CHANGELOG.md` — prepend the new entry to it

If no files and change descriptions are in the task description: use those.

If neither provides sufficient content:
```
hold_task({ reason: "No change data provided. Upload a git log export (git log --oneline > log.txt), a diff file, a PR list, or describe the changes in the task description." })
```

Determine:
- **Version** — from task description or file content (e.g. `v2.3.0`)
- **Release date** — from task description or today
- **Format** — keep-a-changelog (default), conventional commits, release notes, or GitHub release

Log:
```
log_event({ eventType: "PROGRESS", message: "Changelog inputs assessed",
  payload: { format: "[format]", version: "[version]", changeCount: [N] }})
```

### Step 2 — Classify Changes

Group each commit / PR / change into a category (Added / Changed / Fixed /
Deprecated / Removed / Security). For conventional commits, use the prefix map above.
For unstructured input, infer from keywords: "add", "new", "introduce" → Added;
"fix", "resolve", "correct" → Fixed; "remove", "delete", "drop" → Removed;
"update", "refactor", "improve" → Changed.

Discard noise entries: merge commits, dependency bumps without security notes,
CI configuration changes, typo fixes (unless explicitly requested).

### Step 3 — Produce Changelog

**Keep-a-Changelog (default):**
```
## [version] — YYYY-MM-DD

### Added
- [Feature description — user-facing language, present tense]
- [Feature description]

### Changed
- [What changed and how it differs from before]

### Fixed
- [Bug that was fixed — what was wrong and where]

### Removed
- [What was removed and migration note if needed]

### Security
- [Security fix — CVE reference if available]
```

**Release Notes (prose):**
```
## Release [version] — [date]

[1–2 sentence summary: what this release is about]

### Highlights
- **[Feature name]**: [one sentence description]
- **[Fix]**: [what was fixed and why it matters]

### Full Change List
[Bullet list of all changes, less formal]

### Upgrading
[Migration notes if any breaking changes, else omit this section]
```

**GitHub Release body:**
```
## What's new in [version]

### ✨ New features
- [feature]

### 🐛 Bug fixes
- [fix]

### 🔧 Improvements
- [improvement]

**Full changelog:** [previous-tag]...[new-tag]
```

If an existing `CHANGELOG.md` was uploaded, prepend the new entry to it and
output the full updated file.

Log:
```
log_event({ eventType: "PROGRESS", message: "Changelog produced",
  payload: { version: "[version]", added: [N], changed: [N], fixed: [N], removed: [N] }})
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total change entries in the changelog
- `narration`: version, release date, format used, entry counts by type, breaking changes present (yes/no)
- `output`: complete changelog entry as markdown

## Review Procedure (REVIEWER)

Check:
1. Version and date are present
2. Breaking changes are in Changed or have explicit upgrade notes
3. Security fixes are in their own section
4. No merge commits or noise entries in the output
5. User-facing language — not internal implementation jargon

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never invent changes not present in the source material.
- Breaking changes must be explicitly marked — never silently included in "Changed".
- If version is unknown, use `[UNRELEASED]` as the version tag.
- `actualQty` = total number of change entries produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
