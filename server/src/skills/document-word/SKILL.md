---
name: document-word
description: >
  This skill should be used when the user asks to "create a Word document",
  "read a Word file", "edit a .docx file", "extract text from a Word document",
  "summarise a Word document", "analyse a .docx file", "produce a Word report",
  "convert Word content", "review a Word document", or "process a .docx file".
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

# Word Document Operations Skill

## Purpose

Handles LENS tasks that involve reading, analysing, extracting from, or producing
content for Word (.docx) documents. Covers extraction, summarisation, content
review, gap analysis, and producing formatted document drafts.

## What .docx Files Contain

A .docx file is a ZIP of XML parts. When read via `read_shared_file`, the content
is returned as extracted text. Key structural knowledge:

- **Paragraphs** — body text, headings (Heading 1/2/3), and list items
- **Tables** — rows and columns; headers are typically the first row
- **Sections** — logical document divisions (may be marked by headings or page breaks)
- **Metadata** — title, author, last-modified (present in file properties)
- **Tracked changes** — edits by multiple authors (may appear as `[DEL: old :DEL]` / `[INS: new :INS]`)
- **Comments** — annotations attached to ranges of text

When extracted text contains `|` pipe characters and dashes, it represents a table.
Lists are typically preceded by `•`, `-`, or numbered markers.

## Processing Procedure (DOER)

### Step 1 — Claim the Task

Call `claim_task` immediately.

### Step 2 — Locate the Document

Call `list_shared_files` to see available files.

Identify the target `.docx` file from the task description. If not found:
```
hold_task({ reason: "No .docx file found in shared folder. Upload the Word document before processing." })
```

### Step 3 — Read and Inspect

Call `read_shared_file` with the filename.

Log what was found:
```
log_event({ eventType: "PROGRESS", message: "Document read", payload: {
  filename: "[name]",
  estimatedSections: [N],
  hasTable: [true/false],
  estimatedWordCount: [N]
}})
```

### Step 4 — Perform the Requested Operation

**Extraction / summarisation:**
- Identify all headings as the document outline
- Summarise each section in 2–3 sentences
- Extract tables as markdown pipe tables
- Note any tracked changes or comments

**Gap / completeness review:**
- Check each section against the task brief
- Flag missing sections, thin content, or inconsistencies
- Log a structured finding per gap:
  ```
  log_event({ eventType: "NOTE", message: "Gap found", payload: {
    section: "[heading]", issue: "[description]", severity: "high|medium|low"
  }})
  ```

**Draft / rewrite:**
- Preserve the document's existing heading structure
- Use the same tone and terminology as the source text
- Output as clean markdown (headings → `#`/`##`/`###`, lists → `-`, tables → `|`)
- Never invent facts not present in the source or task brief

### Step 5 — Generate Report (if structured output is required)

If the task requires a formatted tabular summary (e.g., table extraction, gap report),
call `generate_report` on the source file with the appropriate `reportType` and
`additionalNotes` describing what to summarise.

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of documents processed (usually 1)
- `narration`: filename, operation performed, section count, key findings
- `output`: full extracted/summarised/drafted content as markdown

## Formatting Rules for Document Output

- Headings: `# Title`, `## Section`, `### Subsection`
- Tables: markdown pipe table with header row and separator
- Lists: `-` for unordered, `1.` for ordered — never Unicode bullets
- Line breaks: blank line between paragraphs — never `\n` within a paragraph
- Emphasis: `**bold**` for key terms, `*italic*` for titles
- Page references: `[p.N]` inline when citing a specific page

## Review Procedure (REVIEWER)

Check:
1. The correct file was processed (filename in narration matches task)
2. Output preserves the source document's structure (headings match)
3. No facts were invented — content is grounded in the source file
4. Tables are correctly formatted
5. If a gap review — severity levels are assigned

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never invent content not present in the source document or task brief.
- Output must be markdown — not plain prose run-on paragraphs.
- If tracked changes are present and the task does not ask for them, note their existence and output the clean (accepted) version.
- `actualQty` = number of documents, not pages.

## Tool Signatures

```
list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string, rowCount?: number, columns?: string[] }

generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string)
  → { tableMarkdown?: string, letterMarkdown?: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
