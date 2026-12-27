---
name: doc-summariser
description: >
  This skill should be used when the user asks to "summarise this paper",
  "summarise this document", "give me a summary of this research",
  "summarise these articles", "produce an abstract for this document",
  "extract key findings from this paper", "summarise this report",
  "condense this document into key points", "summarise research papers",
  "give me the key takeaways from this document",
  or "produce an executive summary of this file".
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

# Document Summariser Skill

## Purpose

Produces structured summaries of uploaded documents — research papers, reports,
articles, technical documents, or any text-heavy file. Adapts summary depth and
format to the document type and audience. Works with PDF, markdown, text, Word
exports, and any format readable via `read_shared_file`.

## Summary Format Selection

| Document type signal | Use format |
|---|---|
| "paper", "research", "study", "findings", scientific title | Research Paper Summary |
| "report", "analysis", "review", "audit" | Report Summary |
| "article", "blog", "post", news-style content | Article Digest |
| "document", "doc", generic file | Executive Summary |
| Multiple files | Multi-Document Synthesis |

---

## Format 1: Research Paper Summary

```
# Research Paper Summary — [Title]
**Authors:** [list] | **Source:** [journal/conference/arXiv ID] | **Date:** [year]

## One-Line Contribution
[Single sentence: what this paper adds to the world]

## Problem
[What gap or challenge does the paper address? Why does it matter?]

## Method / Approach
[How did the authors tackle the problem? Key technique or framework]

## Key Findings
- [Finding 1 — include numbers/metrics if present]
- [Finding 2]
- [Finding 3]

## Limitations
- [What the authors acknowledge as limitations]

## Relevance / Applicability
[Who should read this and why. What decisions it might inform]

## Citation
[Author(s), year, title, source — formatted for reference]
```

---

## Format 2: Report Summary

```
# Report Summary — [Title]
**Source:** [organisation] | **Date:** [date] | **Pages:** [N]

## Purpose of the Report
[What question or problem this report addresses]

## Key Findings
| # | Finding | Significance |
|---|---------|-------------|
| 1 | [finding] | High / Medium / Low |

## Recommendations (if present)
- [Recommendation 1]
- [Recommendation 2]

## Data / Evidence Used
[What data sources, methodology, or evidence base the report draws on]

## Caveats and Limitations
[Any stated scope limitations, data gaps, or caveats]

## Action Items for Reader
[What the reader should do, decide, or follow up on]
```

---

## Format 3: Article Digest

```
# Article Digest — [Title]
**Source:** [publication/author] | **Date:** [date]

## Summary (3 sentences)
[What the article says, in plain language]

## Key Points
- [Point 1]
- [Point 2]
- [Point 3]

## Relevance
[Why this matters for the task context]
```

---

## Format 4: Executive Summary (generic document)

```
# Executive Summary — [Document Title]
**Document type:** [type] | **Date:** [date] | **Length:** [pages/words]

## Purpose
[What this document is for and who it is addressed to]

## Key Content
[3–5 bullet points covering the most important content]

## Decisions or Actions Required
[Anything the reader must decide or do]

## Supporting Detail
[Where to find the detailed information in the document]
```

---

## Format 5: Multi-Document Synthesis

When summarising multiple documents on the same topic:

```
# Multi-Document Synthesis — [Topic]
**Documents reviewed:** [N] | **Date range:** [earliest–latest]

## Common Themes
- [Theme that appears across multiple documents]

## Where Documents Agree
[Key consensus across the set]

## Where Documents Disagree
| Issue | Document A says | Document B says |
|-------|----------------|----------------|
| [topic] | [position] | [position] |

## Synthesis / Recommendation
[What the combined evidence suggests]

## Document Inventory
| # | Title | Source | Date | Key contribution |
|---|-------|--------|------|-----------------|
| 1 | [title] | [source] | [date] | [one line] |
```

---

## Processing Procedure (DOER)

### Step 1 — Claim and Locate

Call `claim_task`. Call `list_shared_files`. Identify documents to summarise.

If no documents are uploaded:
```
hold_task({ reason: "No document files found in shared folder. Upload PDF, markdown, or text files to summarise." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Documents identified for summarisation",
  payload: { documentCount: [N], formatSelected: "[format]" }})
```

### Step 2 — Read

Call `read_shared_file` on each document. Read fully.

For multiple documents, process one at a time and log each:
```
log_event({ eventType: "PROGRESS", message: "Document read",
  payload: { filename: "[name]", estimatedLength: "[short/medium/long]" }})
```

### Step 3 — Select Format and Summarise

Choose the format from the table above. Apply the template exactly.

Fill every template field. If a field is not present in the document, write
`[Not stated in document]` — never leave fields blank silently.

### Step 4 — Generate Report

Call `generate_report` on the primary document:
```
generate_report("[filename]", "both", "document summary for [audience]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of documents summarised
- `narration`: document type(s), format used, word count of summaries, key themes
- `output`: complete summaries as markdown

## Review Procedure (REVIEWER)

Check:
1. Correct summary format was selected for the document type
2. All key findings are present — nothing material omitted
3. Numbers/metrics from the document are preserved accurately
4. No invented content — all claims traceable to the uploaded document
5. Multi-document synthesis distinguishes agreement from disagreement

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never fabricate findings, metrics, or author names.
- If a field cannot be determined from the document, state `[Not stated]` — do not guess.
- For research papers: include the citation block so the reader can locate the source.
- `actualQty` = number of documents summarised (not pages).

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
