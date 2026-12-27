---
name: search
description: >
  This skill should be used when the user asks to "search for this",
  "do a web search on this topic", "search for information about this",
  "find information about this online", "search the web for this",
  "research this topic online", "look up this topic",
  "produce a search strategy for this", "find sources on this topic",
  "search for this information and summarise", "plan a search for this",
  "produce search queries for this research task",
  or "synthesize these search results".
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

# Search Skill

## Purpose

Two modes: SYNTHESIZE (process uploaded search result exports into a structured
research output) and PLAN (produce a comprehensive search strategy with optimised
queries, source recommendations, and a collection framework for the user to
execute). Does not perform live web searches — works from uploaded data or
produces a search strategy.

## Two Modes

| Mode | Input | Output |
|------|-------|--------|
| SYNTHESIZE | Uploaded search results (JSON, CSV, HTML export, text) | Structured research output from the results |
| PLAN | Task description only | Search strategy: queries, sources, collection framework |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded: `read_shared_file` on each. For CSV/JSON, also call `validate_file`.
If no files → PLAN mode.

Extract from task description:
- **Research question** — what needs to be found
- **Context** — why this is being researched
- **Depth** — quick answer vs comprehensive research

Log:
```
log_event({ eventType: "PROGRESS", message: "Search task assessed",
  payload: { mode: "synthesize|plan", resultsFound: [N], topic: "[topic]" }})
```

### Step 2A — SYNTHESIZE Mode

Read all uploaded search result exports. Extract from each result:
- Title and URL (if present)
- Snippet or full content
- Source credibility signals (publication, date, domain type)

Produce a structured research output:

```
# Search Research — [Topic]
**Query / topic:** [from task description or file content]
**Results processed:** [N] | **Date:** [today]

## Top Findings
[Structured summary of what the search results collectively say.
Organise by theme, not by result order.]

## Key Sources
| # | Source | Date | Credibility | Key contribution |
|---|--------|------|------------|----------------|
| 1 | [title / URL] | [date] | High/Medium/Low | [what this source adds] |

## Answer to Research Question
[Direct answer if the results provide one.
Cite sources by number from the table above.]

## Conflicting Information
| Claim | Source(s) supporting | Source(s) opposing |
|-------|---------------------|-------------------|
| [claim] | [source #] | [source #] |

## Unanswered Questions
- [Question the results do not address]

## Quality Notes
- [Any results that appear low-credibility, promotional, or outdated]
```

### Step 2B — PLAN Mode

Produce a search strategy:

```
# Search Strategy — [Topic]
**Research question:** [specific question to answer]
**Depth:** [quick / comprehensive] | **Date:** [today]

## Query Set

### Primary queries (direct answer)
\`\`\`
[exact search query 1]
[exact search query 2]
[exact search query 3]
\`\`\`

### Secondary queries (context / verification)
\`\`\`
[query for background context]
[query to verify a specific claim]
[query for contradicting evidence]
\`\`\`

### Source-specific queries
\`\`\`
site:reddit.com "[topic]"
site:scholar.google.com "[topic]"
filetype:pdf "[topic] report"
"[topic]" after:[YYYY-MM-DD]
\`\`\`

## Recommended Sources
| Source | URL / type | Best for |
|--------|-----------|---------|
| [source name] | [type: database/forum/publication] | [what it's best for] |

## Collection Framework
For each search result, capture:
- [ ] Title + URL
- [ ] Publication / author
- [ ] Date
- [ ] Key claim or finding
- [ ] Credibility assessment (High / Medium / Low)

Then upload the collected results and re-run this task in SYNTHESIZE mode.

## Search Pitfalls to Avoid
- [Query formulation issue specific to this topic]
- [Known noise sources to filter out]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Search task complete",
  payload: { mode: "[mode]", itemsProcessed: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[results file or 'search-plan']", "summary", "search research — [topic]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: results synthesized (SYNTHESIZE) or queries produced (PLAN)
- `narration`: mode, topic, results count, key finding or strategy summary
- `output`: complete synthesis or search strategy as markdown

## Review Procedure (REVIEWER)

Check:
1. SYNTHESIZE: all results cited; conflicting information noted
2. PLAN: queries are specific and varied (not just paraphrases of the topic)
3. Credibility assessment present for sources
4. Unanswered questions / gaps identified

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate search results or source URLs.
- PLAN mode queries must be usable verbatim in a search engine.
- `actualQty` = results synthesized or distinct queries produced.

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
