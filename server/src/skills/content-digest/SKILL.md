---
name: content-digest
description: >
  This skill should be used when the user asks to "digest these articles",
  "summarise these blog posts", "review what I've collected", "process my reading list",
  "digest the content I uploaded", "summarise these news articles",
  "produce a reading digest", "what's new in these articles",
  "review and summarise these documents I've been watching",
  "digest multiple articles into a briefing", or "produce a content digest".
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

# Document Watcher / Content Digest Skill

## Purpose

Processes a batch of uploaded articles, blog posts, or documents — reading and
digesting each, then producing a structured briefing that surfaces key themes,
notable items, and a prioritised reading list. Designed for information-heavy
tasks where the user has collected multiple pieces of content and needs them
distilled into an actionable digest.

## Processing Procedure (DOER)

### Step 1 — Claim and Survey

Call `claim_task`. Call `list_shared_files`.

Identify all text documents (`.md`, `.txt`, `.pdf`, `.html`, exported articles).
Note:
- Total count
- Date range if visible in filenames
- Whether the files share a common topic

If fewer than 2 documents are uploaded:
```
hold_task({ reason: "Only one file found — use the 'doc-summariser' skill for a single document. Upload more articles to produce a digest." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Content batch surveyed",
  payload: { articleCount: [N], topicHint: "[from filenames or task description]" }})
```

### Step 2 — Read Each Article

Call `read_shared_file` on every document. For each, extract:
- **Title**: from file content or filename
- **Source / Author**: if present
- **Date**: if present
- **Core argument / main point**: what is this piece actually saying?
- **Key claims or data points**: specific facts, numbers, or assertions worth preserving
- **Category**: News / Analysis / Opinion / Tutorial / Research / Announcement

Log progress after every 5 articles:
```
log_event({ eventType: "PROGRESS", message: "Articles read",
  payload: { processed: [N], remaining: [N] }})
```

### Step 3 — Identify Cross-Article Themes

After reading all articles, identify:
- **Recurring themes**: topics that appear in 3+ articles
- **Contradictions**: articles that take opposing positions on the same topic
- **Notable items**: something surprising, counter-intuitive, or especially significant
- **Emerging signals**: patterns appearing across articles that suggest a trend

### Step 4 — Produce the Digest

```
# Content Digest
**Period:** [date range or "as submitted"] | **Articles processed:** [N] | **Produced:** [today's date]
**Topic focus:** [inferred from content]

---

## Briefing — What Matters Most
[3–5 sentence plain-language overview of the most important developments
across all the content. Written for a reader who will only read this section.]

---

## Theme Breakdown
| Theme | Articles | Summary |
|-------|---------|---------|
| [theme name] | [N] | [what the articles collectively say about this theme] |

---

## Article-by-Article Digest
| # | Title | Source | Date | Category | Key point |
|---|-------|--------|------|----------|-----------|
| 1 | [title] | [source] | [date] | [type] | [one-line takeaway] |

---

## Notable Items
- **[Item]:** [Why this stands out — surprising, counter-intuitive, significant implication]
- **[Item]:** [Why this stands out]

---

## Contradictions and Debates
| Topic | One view | Opposing view | Source(s) |
|-------|---------|--------------|---------|
| [topic] | [position A] | [position B] | [article A vs article B] |

---

## Prioritised Reading List
For someone with limited time, read in this order:
1. **[Article title]** — [why it's highest priority]
2. **[Article title]** — [why it's second priority]
3. **[Article title]** — [why]

---

## Skippable
[Articles that are redundant, too thin, or already covered by other items in the digest]
- [title]: [why it can be skipped]
```

### Step 5 — Generate Report

Call `generate_report` on the first or primary article:
```
generate_report("[primary article filename]", "summary", "content digest batch")
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of articles processed
- `narration`: topic focus, article count, theme count, notable item count, date range
- `output`: complete digest as markdown

## Review Procedure (REVIEWER)

Check:
1. All uploaded documents are in the article-by-article table (count matches `actualQty`)
2. Briefing section stands alone — a reader who only reads it gets the key message
3. Contradictions section is present if any opposing views were found
4. Prioritised reading list is ordered with explicit reasoning
5. No fabricated sources or dates

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never summarise an article you have not read — every row in the digest table must come from an uploaded file.
- If an article's date is not stated, write `[Date not stated]` — do not infer from filename.
- Keep each "Key point" in the table to one sentence maximum.
- `actualQty` = articles processed (not pages or words).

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
