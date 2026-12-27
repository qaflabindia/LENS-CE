---
name: google-workspace
description: >
  This skill should be used when the user asks to "process a Google Doc",
  "analyse a Google Sheet", "summarise this Google Slides export",
  "work with a Google Drive export", "review exported Google Docs content",
  "produce a report from Google Sheets data", "analyse this Google Workspace export",
  "process content from Google Drive", "summarise this Google Doc",
  or "review and structure this Google Workspace document".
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

# Google Workspace Document Skill

## Purpose

Processes content exported from Google Workspace — Google Docs (`.docx` or `.txt`
exports), Google Sheets (`.xlsx` or `.csv` exports), and Google Slides (`.pptx`
exports). Reads, analyses, and produces structured outputs from these files.
Covers content extraction, data analysis, presentation review, and report
generation from Workspace-originated documents.

## Google Workspace Export Formats

| Google App | Export format to upload | Processed by |
|---|---|---|
| Google Docs | `.docx` or `.txt` | `read_shared_file` |
| Google Sheets | `.xlsx` or `.csv` | `read_shared_file` + `validate_file` |
| Google Slides | `.pptx` | `read_shared_file` |
| Gmail export | `.mbox` or `.txt` | `read_shared_file` |
| Google Drive (multiple docs) | Multiple files | Read each |

## How to Export from Google Workspace

If the user needs guidance on obtaining the files:
- **Google Docs**: File → Download → Microsoft Word (.docx) or Plain text (.txt)
- **Google Sheets**: File → Download → Microsoft Excel (.xlsx) or CSV
- **Google Slides**: File → Download → Microsoft PowerPoint (.pptx)
- **Google Drive (bulk)**: Use Google Takeout or download individually

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Files

Call `claim_task`. Call `list_shared_files`.

Classify each uploaded file by its Google Workspace origin:
- `.docx` / `.txt` → Google Doc
- `.xlsx` / `.csv` → Google Sheet
- `.pptx` → Google Slides
- `.json` → Possibly Drive metadata export

If no files are uploaded:
```
hold_task({ reason: "No Google Workspace export files found. Export the document from Google (File → Download) and upload the file to proceed." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Google Workspace exports identified",
  payload: { docs: [N], sheets: [N], slides: [N] }})
```

### Step 2 — Read and Process by Type

**Google Docs (`.docx` / `.txt`):**
Call `read_shared_file`. Extract:
- Document title and structure (headings)
- Main content sections
- Tables (render as markdown)
- Key decisions, action items, or conclusions

**Google Sheets (`.xlsx` / `.csv`):**
Call `read_shared_file`. Also call `validate_file` for data quality.
Extract:
- Sheet names and structure
- Column headers and data types
- Key metrics, totals, and trends
- Any pivot-style aggregations visible in the data

**Google Slides (`.pptx`):**
Call `read_shared_file`. Extract:
- Slide count and structure
- Slide titles and bullet content
- Speaker notes (if present)
- Key narrative flow

Log per-file progress:
```
log_event({ eventType: "PROGRESS", message: "File processed",
  payload: { filename: "[name]", type: "doc|sheet|slides", contentExtracted: [true/false] }})
```

### Step 3 — Produce Output by Task

Match output format to what the task requests:

**Content extraction / review:**
Produce a structured markdown rendering of the document content.

**Data analysis (Sheets):**
```
## Google Sheets Analysis — [filename]
**Sheets:** [N] | **Rows:** [N] | **Columns:** [headers]

### Data Summary
[Key metrics, totals, trends visible in the data]

### Data Quality
[Validation results: errors, blanks, type mismatches]

### Findings
[What the data shows — plain English]
```

**Presentation review (Slides):**
Use the `document-presentation` skill template — slide inventory, narrative flow,
issues found.

**Document summary (Docs):**
Use the `doc-summariser` skill template — executive summary format.

### Step 4 — Generate Report

Call `generate_report` on the primary file:
```
generate_report("[filename]", "both", "Google Workspace [type] analysis")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of files processed (or rows for Sheet analysis)
- `narration`: file types, doc count, key findings or content extracted, data quality results
- `output`: complete analysis or extraction as markdown

## Review Procedure (REVIEWER)

Check:
1. Correct processing approach was used for each file type
2. For Sheets: data quality results from `validate_file` are included
3. For Slides: slide count is reported
4. All uploaded files are accounted for
5. No fabricated content — all output derived from uploaded files

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never invent document content — only extract what is in the uploaded file.
- If a file cannot be read (binary format issue), note it explicitly and suggest re-exporting.
- For multi-sheet workbooks, process each sheet and report totals per sheet.
- `actualQty` = number of documents processed (not pages).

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
