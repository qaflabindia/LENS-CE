---
name: pdf-to-pptx
description: >
  This skill should be used when the user asks to "convert this PDF to PowerPoint",
  "turn this PDF into slides", "make a deck from this PDF", "convert PDF to PPTX",
  "build a presentation from this scanned document", "turn this report into slides",
  "convert this PDF with tables into a deck", "make slides from this OCR'd PDF",
  or "produce a PowerPoint from this PDF that keeps the tables and text straight".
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
      - extract_pdf_text
      - convert_pdf_to_pptx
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

# PDF → PowerPoint Conversion Skill

## Purpose

Builds a faithful `.pptx` deck from a source PDF, applying judgment the
underlying tool cannot apply on its own. `convert_pdf_to_pptx` has two modes:
**raw** (mechanical — one slide per page, first short line becomes the
heading, remaining lines become bullets verbatim) and **outline** (the
caller supplies exactly what each slide should say). Raw mode cannot tell a
clean paragraph from OCR garble, cannot reconstruct a borderless table, and
cannot condense a dense page into real bullets — it just reflows whatever
text `pdf-parse` found. This skill is the procedure for reading the PDF's
actual content with `extract_pdf_text`, reasoning over it, and building the
outline that makes those judgment calls correctly.

Distinct from `powerpoint` (builds a deck from a topic/brief, not a source
PDF) and `document-pdf` / `document-presentation` (review/extraction only,
produce no `.pptx`). This is the only skill that reads a PDF and writes a
deck.

## Step 1 — Claim and Locate

Call `claim_task`, then `list_shared_files`. Identify the `.pdf` file from
the task description.

If not found:
```
hold_task({ reason: "No .pdf file found in shared folder. Upload the source PDF before converting." })
```

## Step 2 — Extract and Classify Every Page

Call `extract_pdf_text({ filePath })`. It returns up to 20 pages per call
(`maxPages`, hard cap 40) — if `truncated` is true, call again with
`startPage: nextStartPage` until `nextStartPage` is `null`. Do not request
an entire large PDF in one call.

For each page, read the actual `text` field yourself and classify it —
the returned flags are cheap hints, not verdicts:

| Class | Signal | What it means |
|---|---|---|
| Clean text | Coherent sentences, `looksLikelyOcrNoisy: false`, no tables | Safe to condense directly |
| OCR / scanned text | `looksLikelyOcrNoisy: true`, or you spot misrecognized characters / joined words reading it yourself | Needs careful, limited cleanup — see Step 3 |
| Table | `tables` is non-empty (grid-detected), or `hasTabularLayout: true` (borderless — needs manual reconstruction) | Render as a table, not bullets |
| Mixed | Page has both prose and a table/list | Split into two outline entries |
| Image-only | `text` is empty | No text layer at all — nothing to reason about |

If **every** page is short, clean text with no tables, raw mode is
sufficient — skip to Step 5 and call `convert_pdf_to_pptx({ filePath,
title })` without an `outline`. Otherwise build a curated outline (Step 3).
This decision itself is judgment the tool can't make — a PDF with even a
few OCR or table pages should go through outline mode so those pages don't
get mangled by the mechanical fallback.

## Step 3 — Build the Outline

One outline entry per source page by default — keep every slide traceable
back to a page number. Only merge two entries when they are obviously one
continued thought (e.g. a sentence split mid-page by a scan boundary), and
note the merge in that entry's `notes`.

**Clean text page**
- `heading`: the page's own title/first line if it reads as one heading;
  otherwise `"Page N — <topic in your own words>"`.
- `bullets`: condense to ≤6 phrases (not full sentences). Preserve every
  number, name, and claim exactly — compress *phrasing*, never drop or
  round a fact to make it shorter.
- Leave `notes` unset (defaults to the bullets).

**OCR / scanned text page**
- Fix only obvious character-level noise you can defend — a misrecognized
  letter (`Th1s` → `This`), a word split across a line break rejoined.
  Never guess the meaning of an illegible passage or invent what "probably"
  was there.
- If more than roughly a third of the page is illegible or you are not
  confident in the reconstruction, do not write invented bullets. Instead:
  - `heading`: `"Page N (OCR quality low)"`.
  - `bullets`: only what you can confidently confirm, even if that's one line.
  - `notes`: `"[NEEDS REVIEW: OCR quality too low to confidently extract full content]"` followed by the raw extracted text, so the REVIEWER (or a human) can re-check it.

**Table page**
- If `tables` came back non-empty, use those rows directly — they came from
  `pdf-parse`'s grid detection, not your reading. Still sanity-check that
  the first row is plausibly a header before treating it as one.
- If `tables` is empty but `hasTabularLayout` is true, reconstruct it
  yourself: split each tab-heavy line on runs of 2+ spaces or tab
  characters; the first such line is usually the header row.
- Emit `table: { headers, rows }` instead of `bullets`.

**Mixed page**
- Emit two entries for the same source page: one `bullets` entry for the
  prose, one `table` entry for the tabular part. Reference the shared page
  number in both entries' `notes`.

**Image-only page**
- Still emit an entry so slide numbering tracks the source:
  `heading: "Page N"`, `bullets: ["[No extractable text — scanned image or graphic, not OCR'd]"]`.

Log a running tally as you go:
```
log_event({ eventType: "PROGRESS", message: "Page classified", payload: {
  page: [N], class: "clean|ocr|table|mixed|image_only", needsReview: [true/false]
}})
```

## Step 4 — Render

Call `convert_pdf_to_pptx({ filePath, title, outline: [...] })`. Do not
also pass `maxPages` — it's ignored once `outline` is supplied.

If the tool returns `ok: false` with a message like `outline[i]...`, that
means one of your entries is malformed (missing `heading`, or neither
`bullets` nor `table` set) — fix that specific entry and retry, don't
resubmit the whole outline unchanged.

## Step 5 — Log and Submit

```
log_event({ eventType: "PROGRESS", message: "Conversion complete", payload: {
  savedAs: "[filename]", mode: "outline", pagesProcessed: [N],
  cleanText: [N], ocrNoisy: [N], table: [N], mixed: [N], imageOnly: [N], needsReview: [N]
}})
```

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of **source PDF pages** processed, not slides produced
- `narration`: mode used, per-class page counts, filename saved, and every page marked `[NEEDS REVIEW]`
- `output`: the outline as markdown (heading + bullets/table per entry) plus the returned `savedAs` filename

## Review Procedure (REVIEWER)

Check:
1. Every source page is accounted for in the outline, or the narration explains why a page was merged or skipped.
2. No bullet contradicts or adds beyond the extracted text — spot check 2–3 entries against what `extract_pdf_text` actually returned for those pages.
3. `[NEEDS REVIEW]` markers are present wherever OCR confidence was low — not silently smoothed into confident-sounding bullets.
4. Tables have a plausible header row and a row count matching the source.
5. `outline` mode was used whenever the source had any OCR, table, or mixed page — raw mode alone on a mixed-content PDF is a rejection reason.

On approval → `approve_task`. On rejection → `reject_task` with the specific page number(s) and issue.

## Constraints (DOC_OPS_V1)

- Never fabricate content not present in the extracted text — condensing or rephrasing wording is fine; inventing facts, numbers, or names is not.
- OCR correction is limited to obvious character-level noise; never guess the meaning of an illegible passage — flag it with `[NEEDS REVIEW]` instead.
- Every outline entry must stay traceable to a source page number, in its heading or notes.
- `actualQty` = number of PDF pages processed, not slides produced.
- Paginate `extract_pdf_text` on large PDFs (default 20 pages/call) rather than assuming one call covers the whole document.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }

extract_pdf_text(filePath: string, startPage?: number, maxPages?: number, includeTables?: boolean)
  → { totalPages, startPage, pagesReturned, truncated, nextStartPage: number | null,
      pages: [{ num, text, charCount, lineCount, hasTabularLayout, looksLikelyOcrNoisy, tables: string[][][] }] }

convert_pdf_to_pptx(
  filePath: string,
  title?: string,
  maxPages?: number,               // raw mode only, ignored when outline is set
  outputFilename?: string,
  outline?: Array<{
    heading: string,
    bullets?: string[],            // required unless "table" is set
    table?: { headers?: string[], rows: string[][] },
    notes?: string,                 // defaults to bullets/table joined
  }>,
) → { savedAs, mode: 'raw' | 'outline', slideCount, totalPagesInSource, message }

log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
