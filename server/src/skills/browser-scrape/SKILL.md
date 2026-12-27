---
name: browser-scrape
description: >
  This skill should be used when the user asks to "extract data from this web page",
  "scrape this HTML file", "parse this web page export", "extract structured data from this page",
  "scrape this saved HTML", "extract the table from this web page",
  "parse this page content into structured data", "extract links from this page",
  "scrape and structure this web content", "extract data from this saved page",
  "produce a scraping specification for this site",
  or "extract records from this HTML export".
version: 1.0.0
domain: research
policy: RESEARCH_OPS_V1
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

# Web Content Extraction Skill

## Purpose

Extracts and structures data from uploaded web page exports (HTML, JSON, CSV,
or plain text saved from a browser). Parses tables, lists, links, and structured
content into clean, query-ready output. When no file is uploaded, produces a
scraping specification (CSS selectors, field mapping) the user can apply manually.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| EXTRACT | Uploaded HTML / JSON / CSV web export | Structured data as markdown tables or JSON |
| SPEC | Task description only (no file) | Scraping specification with CSS selectors and field mapping |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded: call `read_shared_file` on each. For CSV/JSON, also call `validate_file`.
If no files → SPEC mode.

Determine what data to extract:
- Tables → extract as markdown tables
- Lists / directories → extract as structured list
- Article / text content → extract headings, body, metadata
- Product / listing data → extract name, price, description, attributes
- Links / references → extract URL, anchor text, context

Log:
```
log_event({ eventType: "PROGRESS", message: "Web content assessed",
  payload: { mode: "extract|spec", files: [N], dataType: "[type]" }})
```

### Step 2A — EXTRACT Mode

Parse the uploaded content and produce structured output:

**Table extraction:**
```
## Extracted Table — [source file / page title]
**Rows:** [N] | **Columns:** [N]

| [Header 1] | [Header 2] | [Header 3] |
|-----------|-----------|-----------|
| [value] | [value] | [value] |

**Notes:**
- [Any merged cells, missing values, or parsing limitations noted]
```

**List / directory extraction:**
```
## Extracted Records — [source file]
**Records found:** [N]

| # | [Field 1] | [Field 2] | [Field 3] |
|---|----------|----------|----------|
| 1 | [value] | [value] | [value] |
```

**Link extraction:**
```
## Extracted Links — [source file]
**Links found:** [N]

| Anchor text | URL | Context |
|------------|-----|---------|
| [text] | [url] | [surrounding context] |
```

**Article / text:**
```
## Extracted Content — [source file]
**Title:** [page title]
**URL (if present in file):** [url]
**Published:** [date if present]

### Content
[Cleaned text content with headings preserved]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Data extracted",
  payload: { recordCount: [N], dataType: "[type]" }})
```

### Step 2B — SPEC Mode

Produce a scraping specification:

```
## Scraping Specification — [Target site / topic from task description]

### Target
**URL pattern:** [url pattern from task description]
**Data to extract:** [what the user wants]

### Field Mapping
| Field | CSS Selector | Attribute | Notes |
|-------|-------------|-----------|-------|
| [field name] | [css selector] | text / href / src / data-* | [any notes] |

### Pagination (if applicable)
**Type:** [next-page link / infinite scroll / page parameter]
**Selector / pattern:** [selector or URL pattern]

### Rate limiting guidance
- Space requests: minimum 1 second between requests
- Respect `robots.txt` before scraping
- Check Terms of Service for the target site

### Sample extraction logic (pseudocode)
\`\`\`
for each page:
  fetch URL
  extract fields using selectors above
  follow pagination until no next-page link
\`\`\`
```

### Step 3 — Generate Report

```
generate_report("[source file or 'scrape-spec']", "summary", "web extraction — [topic]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: records extracted (EXTRACT) or fields specified (SPEC)
- `narration`: mode, data type, record count, any parsing limitations noted
- `output`: complete extraction or specification as markdown

## Review Procedure (REVIEWER)

Check:
1. EXTRACT mode: record count stated; parsing limitations noted
2. SPEC mode: CSS selectors are realistic and specific
3. No fabricated data — all records from uploaded files
4. Rate limiting and ToS guidance present in SPEC mode

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate records not present in uploaded files.
- Note all parsing limitations explicitly — do not silently drop fields.
- SPEC mode output is a guide only — the user must verify selectors against the live page.
- `actualQty` = records extracted or fields specified.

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
