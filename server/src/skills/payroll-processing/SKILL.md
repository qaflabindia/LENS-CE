---
name: payroll-processing
description: >
  This skill should be used when the user asks to "process payroll",
  "run monthly payroll", "validate payroll CSV", "generate payroll summary",
  "prepare payroll cover letter", or "submit payroll for review".
version: 1.0.0
domain: payroll
policy: PAYROLL_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - list_shared_files
      - validate_file
      - generate_report
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
---

# Payroll Processing Skill — May 2026

## Purpose

Automates the end-to-end monthly payroll processing lifecycle using a DOER agent
and a REVIEWER agent under the MAKER_CHECKER_GASTI governance model.

## Processing Procedure (DOER)

The DOER agent MUST complete all steps in order. No step may be skipped.

### Step 1 — Locate and Validate CSV

Call `list_shared_files` to discover files in the exports folder.
Identify the payroll CSV (typically named `<month>-<year>-payroll-register.csv`).

Call `validate_file` with the identified filename.

The validator runs all payroll checks automatically:
1. **Schema**: All required columns present in EARNINGS, DEDUCTIONS, NET PAY sections
2. **Data Types**: All numeric fields are valid numbers (no empty strings, no NaN)
3. **Null Checks**: No missing employee IDs, names, emails, bank details
4. **Workday Ceiling**: `daysPayable ≤ totalWorkingDays` for every employee
5. **Days Worked**: `daysPayable = totalWorkingDays − lopDays` for every employee
6. **Pay Calculations**:
   - HRA = 40% × Basic Salary
   - DA = 10% × Basic Salary
   - Transport Allowance = ₹1,600 (fixed)
   - Medical Allowance = ₹1,250 (fixed)
   - Gross = Basic + HRA + DA + Transport + Medical
   - LOP Deduction = (Gross ÷ totalWorkingDays) × lopDays  (pro-rata, rounded)
   - Net Gross = Gross − LOP Deduction
   - PF (Employee) = 12% × Basic
   - Professional Tax = ₹200 (fixed)
   - Net Pay = Net Gross − Total Deductions
7. **Totals**: Sum of individual net pays matches PAYROLL SUMMARY total

**Halt condition**: If ANY error-severity check fails, STOP and report the failures.
Do not proceed to Step 2 until all errors are resolved.

### Step 2 — Generate Payroll Summary

Call `generate_report` with `reportType: "summary"`, the validated filename, and
`outputFormat: "pdf"` (payroll documents are always generated as PDF unless the task
description explicitly requests a different format).

Present the per-employee net-pay table reference to the user for review before proceeding.

### Step 3 — Prepare Cover Letter

Call `generate_report` with `reportType: "cover_letter"`, the same filename,
`outputFormat: "pdf"`, and any user-provided notes as `additionalNotes`.

The cover letter will include:
- Pay period and pay date
- Total headcount
- Total net pay disbursed
- LOP employees list (if any)
- Policy compliance statement (PAYROLL_V1)
- Prepared-by attribution

Present the draft to the user. Allow the user to request edits (re-call with updated `additionalNotes`) before proceeding.

### Step 4 — Submit for Review

Call `submit_task` with:
- `actualHours`: time spent processing this payroll
- `actualQty`: number of employees processed
- `narration`: concise summary including validation pass confirmation, total net pay disbursed, headcount, and number of LOP employees
- `output`: the generated cover letter markdown

After `submit_task` succeeds, notify the user that the task is in PENDING_REVIEW and
a reviewer has been notified.

## Review Procedure (REVIEWER)

The REVIEWER agent or human reviewer evaluates the submission against PAYROLL_V1.

Check:
1. Validation report is attached and shows zero errors
2. Cover letter is present and complete
3. Total net pay is within ±5% variance from previous month (policy rule)
4. No employee has net pay < 0
5. LOP deductions are correctly documented

On approval → call `approve_task`; task transitions to COMPLETED, client is notified.
On rejection → call `reject_task` with feedback; task transitions to REWORK.

## Constraints (PAYROLL_V1)

- Non-negative salary: net pay ≥ 0 for all employees
- Overtime cap: ≤ 40 hours per employee
- Salary ceiling: ≤ ₹20,000 basic (for non-management grades)
- Monthly variance threshold: ≤ 5% deviation from prior month total
- DLT anchoring: mandatory for all disbursements
- Retention: 7-year audit trail required

## Tool Signatures

```
list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

validate_file(filename?: string)
  → { passed, errorCount, warningCount, checks[], summaryText }

generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string, outputFormat?: 'txt' | 'pdf')
  → { savedAs: string, savedPath: string, lineCount: number, message: string }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW', reviewerNotified: boolean }
```
