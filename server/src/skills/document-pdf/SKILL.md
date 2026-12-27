---
name: document-pdf
description: >
  This skill should be used when the user asks to "read a PDF", "extract text from PDF",
  "summarise a PDF document", "analyse a PDF file", "process a PDF", "review a PDF report",
  "extract tables from PDF", "extract data from PDF", "check a PDF invoice",
  "process a scanned PDF", or "review PDF content".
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

# PDF Document Operations Skill

## Purpose

Handles LENS tasks that involve reading, extracting, analysing, or summarising
PDF documents. Covers text extraction, table extraction, invoice/form processing,
report review, and scanned document handling.

## What PDF Files Contain (Extraction Guide)

When a PDF is read via `read_shared_file`, content is extracted as plain text.
Key structural patterns to recognise:

- **Text blocks** — sequential paragraphs; page breaks appear as `---PAGE BREAK---` or similar
- **Tables** — column-aligned text; headers are the first row; cell boundaries are spaces/tabs
- **Forms** — labelled fields (e.g. `Name: ___________`); values follow labels
- **Headers/footers** — repeated content at page tops/bottoms (company name, page numbers)
- **Metadata** — title, author, creation date may appear at document start
- **Scanned PDFs** — OCR text may contain character substitution errors (e.g. `0` for `O`, `1` for `l`)

**Table extraction from PDF text:**
When columns are space-aligned, identify the column positions from the header row.
Reconstruct as markdown pipe table. If column boundaries are ambiguous, log a warning.

**Invoice / structured form recognition:**
Look for: invoice number, date, vendor, line items with quantities/amounts, subtotal, tax, total.
Extract each field explicitly — do not summarise financial figures.

## Processing Procedure (DOER)

### Step 1 — Claim the Task

Call `claim_task` immediately.

### Step 2 — Locate the File

Call `list_shared_files`. Identify the `.pdf` file from the task description.

If not found:
```
hold_task({ reason: "No PDF file found in shared folder. Upload the PDF before processing." })
```

### Step 3 — Read and Classify

Call `read_shared_file` with the filename.

Classify the document type and log:
```
log_event({ eventType: "PROGRESS", message: "PDF read and classified", payload: {
  filename: "[name]",
  documentType: "invoice|report|contract|form|presentation|other",
  estimatedPages: [N],
  hasTable: [true/false],
  hasForm: [true/false],
  ocrQuality: "clean|noisy|scanned"
}})
```

### Step 4 — Perform the Requested Operation

**Text extraction / summarisation:**
- Identify sections by headers or bold text markers
- Summarise each section in 2–3 sentences
- Note page numbers where key information appears (`[p.N]`)

**Table extraction:**
- Identify each table by its header row
- Reconstruct as markdown pipe table
- Note any merged cells or multi-line values
- If table spans pages, concatenate rows

**Invoice / form extraction:**
Produce a structured key-value output:
```
## Extracted Fields
| Field | Value |
|-------|-------|
| Invoice No. | [value] |
| Date | [value] |
| Vendor | [value] |
| Line Items | [count] items |
| Subtotal | [value] |
| Tax | [value] |
| Total | [value] |
```

**Review / gap analysis:**
- Check document against the task brief's criteria
- Flag missing or inconsistent information
- Log each finding with section reference

### Step 5 — Generate Report (if structured output required)

Call `generate_report` if the task requires a formatted summary report from tabular PDF data.
Pass extraction notes as `additionalNotes`.

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of PDFs processed
- `narration`: filename, document type, page count estimate, operation performed, key findings
- `output`: full extracted/summarised content as markdown

## Quality Rules

- For scanned/OCR PDFs — note OCR quality and flag suspicious substitutions (e.g. `l` vs `1`)
- Never round financial figures — always extract exact values as they appear
- If a page is unreadable (blank, image-only without OCR), note it explicitly: `[Page N: unreadable — image only]`
- Do not fabricate extracted values — if a field is absent, write `[not found]`

## Review Procedure (REVIEWER)

Check:
1. Document type is correctly identified
2. Financial figures match exactly (not rounded or paraphrased)
3. Tables are complete — no rows silently dropped
4. Scanned content quality is noted if relevant
5. Output is structured markdown, not prose

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never paraphrase financial or legal text — quote or extract verbatim.
- `actualQty` = number of PDFs processed, not pages.
- If the task involves a scanned PDF with poor OCR, call `hold_task` if accuracy cannot be assured.

## Tool Signatures

```
list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string }

generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string)
  → { tableMarkdown?: string, letterMarkdown?: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
