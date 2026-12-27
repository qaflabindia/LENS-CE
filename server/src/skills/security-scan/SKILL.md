---
name: security-scan
description: >
  This skill should be used when the user asks to "scan dependencies for vulnerabilities",
  "check this package.json for security issues", "audit dependencies for CVEs",
  "review this requirements.txt for vulnerabilities", "security scan these dependencies",
  "check for known vulnerabilities in these packages", "audit this lockfile for CVEs",
  "review dependencies for security risks", "produce a dependency security report",
  "check these npm packages for known exploits",
  or "scan this Gemfile for security vulnerabilities".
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

# Dependency Security Scan Skill

## Purpose

Reads uploaded dependency manifest files and produces a security risk assessment
based on known vulnerability patterns, suspicious package names, and version
age indicators. Flags packages requiring urgent upgrade or replacement.
Works from uploaded files — does not call external CVE databases.

## Supported Manifest Formats

| File | Ecosystem |
|------|-----------|
| `package.json` / `package-lock.json` | Node.js / npm |
| `yarn.lock` | Node.js / Yarn |
| `requirements.txt` / `Pipfile` / `pyproject.toml` | Python |
| `Gemfile` / `Gemfile.lock` | Ruby |
| `pom.xml` | Java / Maven |
| `build.gradle` | Java / Gradle |
| `go.mod` / `go.sum` | Go |
| `Cargo.toml` | Rust |
| `composer.json` | PHP |

## Risk Signals (applied without live CVE lookup)

| Signal | Risk level |
|--------|-----------|
| Package with known historical CVE in name (e.g. `lodash <4.17.21`, `log4j <2.17`) | HIGH / CRITICAL |
| Pinned to a very old version (>2 years behind latest major) | MEDIUM |
| Unpinned / wildcard version (`*`, `latest`, `>=`) | MEDIUM |
| Deprecated or archived package (known abandonware) | HIGH |
| Suspicious package name (typosquat pattern) | HIGH |
| Direct dependency on a package known for supply chain incidents | HIGH |
| No lockfile present | MEDIUM |
| Dev dependency leaking into production build | LOW |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded dependency files: `read_shared_file` on each.
For JSON files, also call `validate_file`.

If no dependency files uploaded:
```
hold_task({ reason: "No dependency files found. Upload package.json, requirements.txt, Gemfile, pom.xml, or equivalent for the target project." })
```

Note:
- Ecosystem(s)
- Total dependency count (direct + transitive if lockfile present)
- Whether a lockfile is present

Log:
```
log_event({ eventType: "PROGRESS", message: "Dependency files loaded",
  payload: { ecosystem: "[ecosystem]", directDeps: [N], hasLockfile: [true/false] }})
```

### Step 2 — Assess Dependencies

For each dependency, apply the risk signal table. Flag:
- Package name + version
- Risk level
- Reason for flagging
- Recommended action (upgrade / replace / pin / review)

### Step 3 — Produce Security Report

```
# Dependency Security Report — [Project]
**Ecosystem:** [ecosystem] | **Total dependencies:** [N] | **Scan date:** [today]
**Note:** This report is based on pattern matching and version age analysis.
Verify findings against the current NVD / OSV / GitHub Advisory Database.

## Risk Summary
| Severity | Count |
|---------|-------|
| CRITICAL | [N] |
| HIGH | [N] |
| MEDIUM | [N] |
| LOW | [N] |

## Critical / High Risk Findings
| Package | Version in use | Risk | Reason | Action |
|---------|--------------|------|--------|--------|
| [package] | [version] | CRITICAL/HIGH | [reason] | Upgrade to [version] / Replace with [alternative] |

## Medium Risk Findings
| Package | Version | Risk | Reason | Action |
|---------|---------|------|--------|--------|

## Low Risk / Observations
| Package | Note |
|---------|------|

## Structural Observations
- [Lockfile present / absent]
- [Wildcard versions count]
- [Deeply outdated packages count]

## Recommended Actions (priority order)
1. [Specific action — package name + what to do]
2. [Next action]

## Disclaimer
This scan applies static heuristics only. Run a live scan (npm audit, pip-audit,
bundler-audit, govulncheck, etc.) against the resolved dependency tree for
definitive CVE results.
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Security scan complete",
  payload: { critical: [N], high: [N], medium: [N], ecosystem: "[ecosystem]" }})
```

### Step 4 — Generate Report

```
generate_report("[manifest file]", "both", "dependency security scan — [ecosystem]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total dependencies reviewed
- `narration`: ecosystem, total deps, CRITICAL count, HIGH count, top risk finding
- `output`: complete security report as markdown

## Review Procedure (REVIEWER)

Check:
1. Disclaimer about static analysis (no live CVE lookup) is present
2. CRITICAL/HIGH findings have specific upgrade targets or alternatives
3. Lockfile status is noted
4. No packages fabricated — all from uploaded manifest

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never claim definitive CVE status without live database lookup — note the limitation.
- Do not fabricate CVE IDs — only reference CVEs that are universally known (Log4Shell, etc.).
- `actualQty` = total dependencies reviewed across all uploaded manifests.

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
