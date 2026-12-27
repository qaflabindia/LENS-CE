---
name: pii-detect
description: >
  This skill should be used when the user asks to "detect PII in this document",
  "find personal information in this file", "scan this for PII",
  "check this content for personally identifiable information",
  "identify PII in this dataset", "find names and emails in this file",
  "scan for sensitive personal data", "detect PII before publishing this",
  "review this file for personal data", "find sensitive information in this content",
  "check this for GDPR-sensitive data", "identify personal data in this export",
  or "scan this file for PII before sharing".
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

# PII Detection Skill

## Purpose

Scans uploaded documents for personally identifiable information (PII) and
sensitive personal data. Produces a structured findings report with PII type,
location, risk level, and redaction recommendations. Supports GDPR, CCPA,
and general data hygiene use cases.

## PII Categories

| Category | Examples | Risk level |
|---------|---------|-----------|
| Direct identifier | Full name, government ID, passport number, SSN | CRITICAL |
| Contact information | Email address, phone number, physical address | HIGH |
| Financial data | Credit card number, bank account, IBAN | CRITICAL |
| Authentication credentials | Password, API key, token, secret | CRITICAL |
| Health / medical | Medical record, diagnosis, prescription | CRITICAL |
| Biometric | Fingerprint, facial scan reference, DNA | CRITICAL |
| Location data | GPS coordinates, precise home/work address | HIGH |
| Date of birth | Full date of birth | HIGH |
| Demographic | Race, ethnicity, religion, sexual orientation, political view | HIGH |
| Pseudonymous | User ID, username, cookie ID (linkable to identity) | MEDIUM |
| Professional | Employer, job title, salary (in context) | MEDIUM |
| Indirect identifier | Age + city + profession combination | MEDIUM |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each. For structured data files,
also call `validate_file`.

If no files:
```
hold_task({ reason: "No content provided. Upload the document, dataset, or file to scan for PII." })
```

Note:
- File types and approximate record count
- Whether this is structured (CSV/JSON) or unstructured (text/PDF)

Log:
```
log_event({ eventType: "PROGRESS", message: "Content loaded for PII scan",
  payload: { files: [N], contentType: "structured|unstructured", recordCount: [N] }})
```

### Step 2 — Scan for PII

For each file, identify PII instances by category.
For structured data (CSV/JSON), identify which columns/fields contain PII.
For unstructured text, identify specific occurrences.

**Important**: Do NOT reproduce actual PII values in the report. Reference them
as `[REDACTED]` or describe their pattern (e.g. "email address pattern found").

### Step 3 — Produce PII Report

```
# PII Detection Report — [Filename / Dataset]
**Files scanned:** [N] | **Scan date:** [today]
**Content type:** Structured / Unstructured

## Risk Summary
| Risk level | PII types found | Count |
|-----------|----------------|-------|
| CRITICAL | [types] | [N instances/fields] |
| HIGH | [types] | [N] |
| MEDIUM | [types] | [N] |

## Overall Risk Assessment
**[CRITICAL / HIGH / MEDIUM / LOW / CLEAN]**
[One sentence: highest risk finding and recommended immediate action]

---

## Findings by Category

### CRITICAL

| # | Category | Location | Pattern / Description | Recommendation |
|---|---------|---------|----------------------|---------------|
| 1 | [category] | [file/column/section] | [pattern description — NOT the actual value] | Redact / Remove / Encrypt |

### HIGH
| # | Category | Location | Pattern / Description | Recommendation |
|---|---------|---------|----------------------|---------------|

### MEDIUM
| # | Category | Location | Pattern / Description | Recommendation |
|---|---------|---------|----------------------|---------------|

---

## Structured Data: Column Risk Assessment (if applicable)
| Column / Field | PII Category | Risk | Action |
|---------------|-------------|------|--------|
| [column name] | [category] | CRITICAL/HIGH/MEDIUM | Keep / Pseudonymise / Remove |

---

## Redaction Recommendations
| Priority | Action | What to do |
|----------|--------|-----------|
| 1 | [action] | [specific change — e.g. "Remove column 'full_name' or replace with pseudonym"] |

## Compliance Notes
- **GDPR Article 4**: The following PII types found constitute personal data under GDPR: [list]
- **Retention**: [Any retention-related observations based on data age if dates present]
- **Minimisation**: [Fields present that may not be necessary for the stated purpose]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "PII scan complete",
  payload: { critical: [N], high: [N], medium: [N], overallRisk: "[level]" }})
```

### Step 4 — Generate Report

```
generate_report("[source file]", "both", "PII detection — [file/dataset name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total PII instances / fields identified
- `narration`: files scanned, overall risk level, CRITICAL count, HIGH count, primary redaction action recommended
- `output`: complete PII report as markdown

## Review Procedure (REVIEWER)

Check:
1. No actual PII values reproduced in the report — only patterns and locations
2. All PII categories assessed (not just obvious ones like email/name)
3. Column risk assessment present for structured data
4. Redaction recommendations are specific and prioritised
5. Compliance notes present

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never reproduce actual PII values (names, emails, IDs, cards) in the report output.
- Always describe PII by pattern or location, not by value.
- This is a detection-only skill — it does not redact or modify the source files.
- `actualQty` = total PII instances or fields identified.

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
