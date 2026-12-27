---
name: ocr-and-documents
description: >
  This skill should be used when the user asks to "extract text from this scan",
  "read this scanned document", "OCR this image", "extract content from this image",
  "process this scanned PDF", "read the text in this image",
  "extract data from this scanned form", "process this invoice image",
  "read this handwritten or printed document", "extract text from this photo of a document",
  or "process scanned documents and images".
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

# OCR and Document Extraction Skill

## Purpose

Extracts and structures text content from uploaded scanned documents, image
files, and PDFs that contain embedded text or images. Uses `read_shared_file`
which handles PDF-to-text conversion. Produces clean, structured extractions
with quality assessment, flagging where content is unclear or unreadable.

## Supported Input Types

| Format | What `read_shared_file` provides |
|---|---|
| PDF (text-based) | Full text content, page by page |
| PDF (scanned, image-based) | Extracted text where possible; may be limited |
| DOCX | Full text with structure |
| Plain text / markdown | Content as-is |
| Image files (PNG, JPG) | May extract embedded text if supported |

**Note:** For image-heavy or hand-written documents where automatic extraction
is insufficient, the agent will flag what could not be read and provide a
structured template for manual transcription.

## Document Type Reference

| Document signal | Extraction approach |
|---|---|
| Invoice / receipt | Extract: vendor, date, line items, totals, tax |
| Form / questionnaire | Extract: field names and values |
| Contract / legal | Extract: parties, dates, key clauses, obligations |
| Report / article | Extract: title, sections, key content |
| Table-heavy document | Extract: table structure as markdown tables |
| Mixed content | Extract each section by type |

## Processing Procedure (DOER)

### Step 1 — Claim and Identify Files

Call `claim_task`. Call `list_shared_files`.

Identify uploaded files. If none:
```
hold_task({ reason: "No document files found. Upload the scanned PDF, image, or document file." })
```

Classify each file by document type from the task description or filename.

Log:
```
log_event({ eventType: "PROGRESS", message: "Documents identified for extraction",
  payload: { fileCount: [N], documentTypes: ["[invoice/form/report/...]"] }})
```

### Step 2 — Extract Content

Call `read_shared_file` on each file.

Assess extraction quality immediately:
- **High quality**: text is clean, structured, parseable
- **Medium quality**: text extracted but formatting broken or partial
- **Low quality**: minimal text extracted — likely scanned image without OCR

Log extraction quality:
```
log_event({ eventType: "PROGRESS", message: "Content extracted",
  payload: { filename: "[name]", quality: "high|medium|low", extractedLength: [N] }})
```

If quality is **low**, flag immediately:
```
log_event({ eventType: "NOTE", message: "Low extraction quality",
  payload: { filename: "[name]", reason: "Scanned image — limited text extraction possible", recommendation: "Re-upload as a text-based PDF or provide a typed version" }})
```

### Step 3 — Structure the Extraction

Apply the appropriate template based on document type:

**Invoice / Receipt:**
```
## Extracted: Invoice — [filename]
**Extraction quality:** High / Medium / Low

| Field | Extracted value |
|-------|----------------|
| Vendor / Supplier | [value] |
| Invoice number | [value] |
| Invoice date | [value] |
| Due date | [value] |
| Bill to | [value] |

### Line Items
| Description | Qty | Unit price | Total |
|------------|-----|-----------|-------|
| [item] | [qty] | [price] | [total] |

| Summary | Amount |
|---------|--------|
| Subtotal | [value] |
| Tax ([rate]%) | [value] |
| **Total** | **[value]** |

### Unreadable Fields
- [Field]: [UNREADABLE — describe what was seen]
```

**Form / Questionnaire:**
```
## Extracted: Form — [filename]
**Extraction quality:** High / Medium / Low

| Field / Question | Response |
|-----------------|---------|
| [field name] | [extracted value or BLANK] |

### Unreadable Fields
- [Field name]: [UNREADABLE]
```

**Report / Article:**
```
## Extracted: [Document type] — [filename]
**Extraction quality:** High / Medium / Low
**Estimated pages:** [N] | **Sections found:** [N]

### Full Extracted Content

[Cleaned and structured text content, preserving section headings,
formatted as markdown with headings and paragraphs]
```

**Table extraction:**
```
## Extracted Tables — [filename]

### Table [N]: [title if present]
| [Header 1] | [Header 2] | [Header 3] |
|-----------|-----------|-----------|
| [value] | [value] | [value] |
```

### Step 4 — Validate Structured Data

For extracted data with fields (invoices, forms), call `validate_file` to
check completeness and flag missing required fields:
```
validate_file("[filename]")
```

### Step 5 — Generate Report

Call `generate_report` on the primary document:
```
generate_report("[filename]", "both", "OCR extraction — [document type]")
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of documents / pages processed
- `narration`: document types, extraction quality (high/medium/low per file), fields extracted, unreadable fields count
- `output`: complete structured extraction as markdown

## Review Procedure (REVIEWER)

Check:
1. Extraction quality is assessed and stated for each file
2. Unreadable fields are explicitly flagged — not silently omitted
3. Invoice/form extractions include all standard fields (even if BLANK or UNREADABLE)
4. Tables are rendered as markdown tables, not prose
5. No fabricated values — all content derived from the uploaded file

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never guess unreadable content — use `[UNREADABLE]` or `[UNCLEAR: best-effort read]`.
- If extraction quality is low, always recommend a remediation step (re-upload as text PDF, retype).
- Currency values must be preserved exactly as extracted — do not convert currencies.
- `actualQty` = number of pages processed (or documents if page count unavailable).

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
