---
name: healthcheck
description: >
  This skill should be used when the user asks to "check system health",
  "review these health check results", "analyse these logs for errors",
  "produce a system health report", "review this health status export",
  "check the health of this service", "summarise these monitoring alerts",
  "review this log file for issues", "analyse this metrics export",
  "produce a health summary from these logs",
  "diagnose issues from this health check output",
  or "review this system status report".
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

# System Health Check Skill

## Purpose

Reads uploaded system health check outputs, log files, metrics exports, and
monitoring alert dumps. Produces a structured health report: status by component,
issues found, severity classification, and recommended actions.

## Input Format Reference

| Input type | What to upload |
|-----------|---------------|
| Log file | `.log`, `.txt` — application or system logs |
| Metrics export | `.csv`, `.json` — time-series metrics from monitoring tools |
| Health check output | JSON or text output from `/health` endpoints |
| Alert dump | Exported alerts from PagerDuty, OpsGenie, Datadog, etc. |
| Error report | Aggregated error counts, stack traces |

## Severity Classification

| Severity | Criteria |
|---------|---------|
| CRITICAL | Service down, data loss risk, active error loop |
| HIGH | Elevated error rate, degraded performance, approaching threshold |
| MEDIUM | Intermittent errors, warning-level metrics, single failures |
| LOW | Minor anomalies, noise-level events, informational |
| HEALTHY | No issues — metrics within normal bounds |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.
For structured files (CSV, JSON), also call `validate_file`.

If no files uploaded:
```
hold_task({ reason: "No health check data provided. Upload log files, metrics exports, health check JSON, or alert dumps." })
```

Identify:
- File types: log / metrics / health-endpoint / alerts
- Services or components mentioned
- Time range covered

Log:
```
log_event({ eventType: "PROGRESS", message: "Health check data loaded",
  payload: { files: [N], servicesFound: ["[svc1]", "[svc2]"], timeRange: "[from]–[to]" }})
```

### Step 2 — Analyse

For each file:
- **Logs**: count ERROR, WARN, FATAL entries; identify repeating error messages; extract top error types
- **Metrics**: identify values above threshold (CPU >80%, memory >90%, error rate >1%, latency >p99 target)
- **Health endpoint output**: parse `status` fields; flag any `unhealthy` or `degraded` entries
- **Alerts**: group by severity; identify firing vs resolved; find recurring alert names

### Step 3 — Produce Health Report

```
# System Health Report — [Service / System Name]
**Data source:** [filename(s)] | **Period:** [time range] | **Report date:** [today]

## Overall Status
**[HEALTHY / DEGRADED / CRITICAL]**
[One sentence summary of the overall health picture]

---

## Component Status

| Component | Status | Key metric | Issues |
|-----------|--------|-----------|--------|
| [component] | ✅ HEALTHY / ⚠️ DEGRADED / ❌ CRITICAL | [metric value] | [issue count] |

---

## Issues Found

### CRITICAL
| # | Component | Issue | First seen | Count |
|---|-----------|-------|------------|-------|
| 1 | [component] | [issue description] | [time] | [N] |

### HIGH
| # | Component | Issue | First seen | Count |
|---|-----------|-------|------------|-------|

### MEDIUM
| # | Component | Issue | First seen | Count |
|---|-----------|-------|------------|-------|

### LOW / Informational
| # | Component | Note |
|---|-----------|------|

---

## Top Error Messages (if log data present)
| Error message (truncated) | Count | Component |
|--------------------------|-------|-----------|
| [message] | [N] | [component] |

---

## Metrics Summary (if metrics data present)
| Metric | Current | Threshold | Status |
|--------|---------|-----------|--------|
| [metric name] | [value] | [threshold] | ✅ / ⚠️ / ❌ |

---

## Recommended Actions

| Priority | Action | Component | Urgency |
|----------|--------|-----------|---------|
| 1 | [specific action] | [component] | Immediate / This week / Monitor |

---

## Observations
- [Any patterns: recurring errors, time-correlated spikes, component dependencies affected]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Health report produced",
  payload: { overallStatus: "HEALTHY|DEGRADED|CRITICAL", criticalCount: [N], highCount: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary log or metrics file]", "both", "health check — [service/system]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total issues found (CRITICAL + HIGH + MEDIUM counts)
- `narration`: system/service, time range, overall status, critical issue count, top recommended action
- `output`: complete health report as markdown

## Review Procedure (REVIEWER)

Check:
1. Overall status matches the severity of the issues found
2. CRITICAL items have recommended actions
3. No issues silently ignored — all ERROR/FATAL log entries are accounted for
4. Metrics thresholds used are stated
5. Report covers all uploaded files

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- Never assume a service is healthy if data is missing — note `[No data for this component]`.
- Threshold values are assumed defaults unless specified in the task description.
- Do not recommend specific tools or vendor products for remediation.
- `actualQty` = total distinct issues found across all severity levels.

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
