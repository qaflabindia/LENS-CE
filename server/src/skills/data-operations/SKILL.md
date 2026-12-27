---
name: data-operations
description: >
  This skill should be used when the user asks to "validate a data file",
  "check data quality", "process uploaded CSV", "validate imported file",
  "run data quality checks", "process bulk data upload", "validate flat file",
  "check file format", "process data export", or "validate data before import".
  Use this skill for any file validation or data processing task that is NOT payroll
  (use payroll-processing for payroll CSV files).
version: 1.0.0
domain: data
policy: DATA_OPS_V1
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
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Data Operations Skill

## Purpose

Handles generic data file validation, quality checking, and processing tasks.
Covers any CSV, JSON, or flat file validation that is not covered by a more
specific domain skill (payroll-processing for payroll files, mis-reporting for
analytics exports).

## Processing Procedure (DOER)

Complete all steps in order. Never submit without a validation result.

### Step 1 — Claim the Task

Call `claim_task` immediately. Do not perform any work before claiming.

### Step 2 — Discover Files

Call `list_shared_files` to see all available files in the shared folder.

Identify the target file from the task description. If the task description does not
name a file, select the most recently uploaded file that matches the task context.

If no matching file is found, call `hold_task` with reason:
`"Target file not found in shared folder. Uploader must upload the file before processing."`

### Step 3 — Inspect File (if needed)

If the task requires understanding file structure or content before validating:
Call `read_shared_file` with the filename to inspect a sample.

Log a brief content summary:
```
log_event({ eventType: "PROGRESS", message: "File inspected — [N] rows, columns: [list]" })
```

### Step 4 — Validate

Call `validate_file` with the target filename.

Log the validation outcome:
```
log_event({ eventType: "PROGRESS", message: "Validation complete — passed: [true/false], errors: [N], warnings: [N]" })
```

**If validation fails (errorCount > 0):**
- Report each error category clearly to the user.
- Call `hold_task` if the file must be corrected before the task can proceed.
- Do not call `generate_report` on a failed file unless the task explicitly requests a failure report.

### Step 5 — Generate Report (if required)

If the task requires a structured validation report or summary, call `generate_report`:
- `reportType: "summary"` — tabular data summary and quality metrics
- `reportType: "both"` — summary table + narrative for stakeholder distribution

Pass specific reporting instructions from the task as `additionalNotes`.

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent on validation and processing
- `actualQty`: number of records processed
- `narration`: filename, row count, validation result (pass/fail), error/warning counts, any remediation notes
- `output`: generated report markdown if a report was produced, otherwise the validation summary text

## Review Procedure (REVIEWER)

Check:
1. The correct file was processed (filename matches task description)
2. Validation was run and results are present in the narration
3. If validation failed — hold_task was called, not submit_task
4. If a report was requested — report is attached as output
5. Row count is plausible given expected file size

On approval → call `approve_task`.
On rejection → call `reject_task` with specific feedback.

## Constraints (DATA_OPS_V1)

- Never submit without running `validate_file` first.
- Never generate a report on a file that failed validation unless explicitly instructed.
- If the file is a payroll CSV (contains EARNINGS/DEDUCTIONS/NET PAY sections), use the
  `payroll-processing` skill instead — it has specific business validation rules.
- Record actual row count in `actualQty`, not an estimated count.

## Tool Signatures

```
list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string, rowCount?: number, columns?: string[] }

validate_file(filename?: string)
  → { passed, errorCount, warningCount, checks[], summaryText }

generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string)
  → { tableMarkdown?: string, letterMarkdown?: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW', reviewerNotified: boolean }
```
