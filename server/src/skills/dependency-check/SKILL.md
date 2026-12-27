---
name: dependency-check
description: >
  This skill should be used when the user asks to "audit these dependencies",
  "check for outdated packages", "review this package.json for upgrades",
  "find unused dependencies", "check for duplicate dependencies",
  "audit this lockfile", "review dependencies for conflicts",
  "find outdated npm packages", "check for deprecated packages",
  "produce a dependency audit report", "review dependencies for bloat",
  or "identify which packages need upgrading".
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

# Dependency Audit Skill

## Purpose

Audits uploaded dependency manifest files for quality issues: outdated packages,
version conflicts, duplicates, missing pinning, and unnecessary dependencies.
Distinct from `security-scan` (which focuses on CVEs); this skill focuses on
dependency hygiene and upgrade planning.

## Audit Checks

| Check | What it finds |
|-------|--------------|
| Outdated packages | Pinned to an old version (major or multiple minor versions behind) |
| Unpinned versions | `*`, `latest`, `>=`, `^X` (may pull unexpected upgrades) |
| Duplicate packages | Same package required at different versions |
| Peer dependency conflicts | Package A requires X@1, Package B requires X@2 |
| Dev/prod confusion | Dev tools in production dependencies or vice versa |
| Deprecated packages | Packages flagged as unmaintained in their registry |
| Unused declarations | Declared but not imported in main entry points |
| Bundle bloat candidates | Very large packages where lighter alternatives exist |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each. For JSON, call `validate_file`.

Identify:
- Manifest file type (package.json, requirements.txt, etc.)
- Lockfile presence
- Dependency count: direct + dev

If no files:
```
hold_task({ reason: "No dependency manifest provided. Upload package.json, requirements.txt, Gemfile, or equivalent." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Dependency files loaded",
  payload: { ecosystem: "[ecosystem]", directDeps: [N], devDeps: [N], hasLockfile: [true/false] }})
```

### Step 2 — Audit

Apply each check in the audit table. For each finding, record:
- Package name and current version
- Issue type
- Recommended action

### Step 3 — Produce Audit Report

```
# Dependency Audit — [Project]
**Ecosystem:** [ecosystem] | **Total dependencies:** [N direct + N dev]
**Lockfile:** Present / Absent | **Audit date:** [today]

## Audit Summary
| Issue type | Count |
|-----------|-------|
| Outdated (major version behind) | [N] |
| Outdated (minor/patch behind) | [N] |
| Unpinned versions | [N] |
| Duplicates / version conflicts | [N] |
| Dev/prod confusion | [N] |
| Deprecated / unmaintained | [N] |
| Bundle bloat candidates | [N] |

## Outdated Packages
| Package | Current | Recommended | Notes |
|---------|---------|-------------|-------|
| [package] | [version] | [target version or "check registry"] | [breaking changes warning if major] |

## Unpinned Versions
| Package | Current spec | Risk | Recommendation |
|---------|------------|------|---------------|
| [package] | `^1.2.0` / `>=2` / `*` | MEDIUM/LOW | Pin to exact version in lockfile |

## Version Conflicts / Duplicates
| Package | Version A | Version B | Where required |
|---------|----------|----------|---------------|
| [package] | [v1] | [v2] | [dep A] vs [dep B] |

## Dev/Prod Confusion
| Package | Declared in | Should be in | Reason |
|---------|------------|-------------|--------|
| [package] | dependencies | devDependencies | [build-only tool] |

## Deprecated / Unmaintained
| Package | Status | Replacement |
|---------|--------|------------|
| [package] | No releases in >2 years / archived | [replacement package or "no direct alternative"] |

## Bundle Bloat Candidates
| Package | Why flagged | Lighter alternative |
|---------|------------|-------------------|
| [package] | [reason] | [alternative] |

## Upgrade Priority Plan
| Priority | Package | Current | Target | Effort |
|----------|---------|---------|--------|--------|
| 1 | [package] | [version] | [version] | Low / Medium / High |

## Structural Recommendations
- [e.g. "Add lockfile to version control"]
- [e.g. "Run audit against lockfile to resolve peer conflicts"]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Dependency audit complete",
  payload: { outdated: [N], unpinned: [N], deprecated: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[manifest file]", "both", "dependency audit — [project]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues found across all audit checks
- `narration`: ecosystem, total deps, outdated count, deprecated count, key upgrade recommendations
- `output`: complete audit report as markdown

## Review Procedure (REVIEWER)

Check:
1. All 8 audit checks are reported (not just ones with findings)
2. Upgrade priority plan covers at least the top 5 outdated packages
3. No packages fabricated — all from uploaded manifest
4. Breaking change warnings present for major version upgrades

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Version recommendations are based on pattern analysis only — user must verify against registry.
- Never claim a package is unused without seeing import/usage files.
- `actualQty` = total issues found across all audit checks.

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
