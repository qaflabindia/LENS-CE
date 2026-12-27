---
name: web-fetch
description: >
  This skill should be used when the user asks to "fetch this URL",
  "retrieve this web page content", "get the content from this URL",
  "fetch and process this page", "extract content from this URL",
  "retrieve this API response", "get this web page and summarise it",
  "fetch this content and extract the data", "process this URL's content",
  "read this page and produce a summary", "retrieve and parse this endpoint",
  or "fetch this page and extract the structured data".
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

# Fetch Skill

## Purpose

Two modes: EXTRACT (process uploaded web page or API response content into a
clean, structured output) and SPEC (produce a fetch specification — the exact
HTTP request, headers, and response parsing instructions the user needs to
retrieve the content themselves). Does not make live HTTP requests — works
from uploaded page exports or produces request specifications.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| EXTRACT | Uploaded HTML, JSON API response, or saved web page | Cleaned, structured content |
| SPEC | URL + task description (no file) | HTTP fetch specification + parsing guide |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded: `read_shared_file` on each.
If no files: SPEC mode (use URL from task description).

If no files and no URL: 
```
hold_task({ reason: "No content provided. Upload the saved web page (HTML), API response (JSON), or provide the URL to produce a fetch specification." })
```

Determine:
- Content type: HTML page / JSON API response / XML feed / plain text
- What to extract: article text / structured data / links / metadata / table data

Log:
```
log_event({ eventType: "PROGRESS", message: "Fetch task assessed",
  payload: { mode: "extract|spec", contentType: "[type]", url: "[from task or file]" }})
```

### Step 2A — EXTRACT Mode

Read uploaded content and produce clean structured output appropriate to type:

**HTML page (article / document):**
```
## Extracted Content — [page title or filename]
**Source:** [URL if in file] | **Extracted:** [today]

### Metadata
| Field | Value |
|-------|-------|
| Title | [title] |
| Author | [if present] |
| Published | [date if present] |
| Description | [meta description if present] |

### Content
[Clean text content — HTML tags stripped, formatting preserved where meaningful.
Tables rendered as markdown tables. Code blocks preserved.]

### Links extracted
| Anchor text | URL | Type |
|------------|-----|------|
| [text] | [url] | Internal / External |
```

**JSON API response:**
```
## Extracted API Response — [endpoint or filename]
**Endpoint:** [URL if in task description]

### Response structure
[Describe the top-level structure]

### Extracted data
[Render the key data as a markdown table or formatted list]

### Schema inferred
\`\`\`json
{
  "[field]": "[type — description]"
}
\`\`\`
```

### Step 2B — SPEC Mode

Produce a complete fetch specification:

```
## Fetch Specification — [URL or topic]

### Request
\`\`\`
Method: GET
URL: [URL from task description]
Headers:
  Accept: application/json  (or text/html)
  User-Agent: [reasonable browser UA string]
  [Any auth headers if indicated in task]
\`\`\`

### Authentication (if required)
[Auth method inferred from URL pattern / task description]

### Expected response
**Content-Type:** [expected]
**Key fields to extract:**
| Field | JSON path / CSS selector | Description |
|-------|------------------------|-------------|
| [field] | [path or selector] | [what it contains] |

### Pagination (if applicable)
[How to paginate: next-page link / offset parameter / cursor]

### Rate limiting guidance
- Respect `Retry-After` headers
- Default to 1 request/second for unknown APIs
- Check `robots.txt` for crawl policy

### What to do with the response
Upload the raw response as a shared file, then re-run this task in EXTRACT mode.
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Fetch task complete",
  payload: { mode: "[mode]", contentType: "[type]" }})
```

### Step 3 — Generate Report

```
generate_report("[content file or 'fetch-spec']", "summary", "fetch — [URL or topic]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: records / items extracted (EXTRACT) or fields specified (SPEC)
- `narration`: mode, content type, key data extracted or spec summary
- `output`: extracted content or fetch specification as markdown

## Review Procedure (REVIEWER)

Check:
1. EXTRACT: all key content extracted; HTML tags not leaking into output
2. SPEC: request headers are realistic and complete
3. Pagination handling addressed for list endpoints
4. No fabricated content in EXTRACT mode

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never make live HTTP requests — produce content from uploaded files or fetch specs only.
- Never fabricate API responses or page content.
- `actualQty` = records extracted or specification fields produced.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
