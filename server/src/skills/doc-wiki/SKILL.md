---
name: doc-wiki
description: >
  This skill should be used when the user asks to "build a knowledge wiki",
  "create a knowledge base from these documents", "organise these notes into a wiki",
  "build a structured knowledge base", "maintain the knowledge wiki",
  "add this to the wiki", "query the knowledge base", "update the wiki",
  "lint the knowledge base", "audit the wiki for gaps",
  "ingest this document into the knowledge base",
  or "build a compounding knowledge base from these files".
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

# Knowledge Wiki Skill

## Purpose

Builds and maintains a structured, interlinked knowledge base (wiki) from
uploaded documents. Based on the Karpathy wiki pattern: sources are read and
distilled into a set of entity and concept pages that cross-reference each
other. The wiki compounds — each new source enriches existing pages rather than
creating isolated summaries.

## Wiki Architecture

```
knowledge-wiki.md          ← Single output file maintained by the agent
  ## Schema                ← Domain, conventions, tag taxonomy
  ## Index                 ← All pages with one-line summaries
  ## Log                   ← Chronological action record
  ## Entities              ← Specific named things (people, tools, products)
  ## Concepts              ← Topics and ideas
  ## Comparisons           ← Side-by-side analyses
```

The output is a single `knowledge-wiki.md` file the user can upload back as a
shared file for future sessions.

## Operation Selection

| Task signal | Operation |
|---|---|
| "build", "create", "start wiki" | INIT — create new wiki structure |
| "add", "ingest", "process this source" | INGEST — add to existing wiki |
| "query", "what does the wiki say about", "find" | QUERY — search wiki |
| "lint", "audit", "health check" | LINT — surface issues |
| "update", "revise page on" | UPDATE — edit an existing page |

---

## INIT — Create New Wiki

When no `knowledge-wiki.md` exists in shared files:

1. Ask the user what domain the wiki covers (if not specified in the task).
2. Produce the initial `knowledge-wiki.md`:

```markdown
# Knowledge Wiki — [Domain]

## Schema
**Domain:** [what this wiki covers]
**Conventions:** file names are section headers; use [[wikilinks]] to link pages;
every claim must trace to a source; pages over 200 lines should be split.
**Tag taxonomy:** [10–15 domain-specific tags — e.g., model, technique, person, dataset, benchmark]
**Page thresholds:** Create a page when a concept appears in 2+ sources or is central to one.

## Index
> All wiki pages listed with one-line summaries. Updated on every ingest.
> Total pages: 0 | Last updated: [date]

## Log
> Chronological record of all wiki actions. Append-only.
> [date] — INIT: Wiki created. Domain: [domain].

## Entities
<!-- Named specific things: products, tools, people, organisations -->

## Concepts
<!-- Topics, ideas, techniques, methodologies -->

## Comparisons
<!-- Side-by-side analyses of related entities or concepts -->
```

---

## INGEST — Add a Source to the Wiki

When the user provides a document to ingest:

1. Read `knowledge-wiki.md` from shared files (the existing wiki). If none exists, run INIT first.
2. Read the new source document.
3. **Orient against the existing wiki** — search the Index for all entities/concepts mentioned in the source. This prevents creating duplicate pages.
4. For each entity/concept from the source:
   - If a page exists: add new information, update claims, note contradictions.
   - If no page exists and it meets the threshold (2+ mentions or central): create a new page.
5. Every new or updated page must cross-reference at least 2 other wiki pages using `[[page name]]` notation.
6. Update the Index with any new pages.
7. Append to the Log: `[date] — INGEST: [source title]. Created: [N] pages. Updated: [N] pages.`

**Page format:**

```markdown
### [[Page Name]]
**Type:** Entity | Concept | Comparison
**Tags:** [from taxonomy]
**Sources:** [source filename]
**Confidence:** High | Medium | Low
**Updated:** [date]

[Content — plain prose, cross-references via [[wikilinks]], claims attributed to sources]
```

Log each significant step:
```
log_event({ eventType: "PROGRESS", message: "Source ingested",
  payload: { source: "[filename]", pagesCreated: [N], pagesUpdated: [N] }})
```

---

## QUERY — Search the Wiki

When the user asks a question about the wiki's domain:

1. Read `knowledge-wiki.md`.
2. Search the Index for relevant page names.
3. Read the relevant entity/concept sections.
4. Synthesise an answer citing specific wiki pages: "Based on [[page-a]] and [[page-b]]..."
5. If the answer is substantial (a deep comparison or novel synthesis), propose adding it as a Comparison page.

---

## LINT — Audit the Wiki

When the user asks to health-check the wiki:

1. Read `knowledge-wiki.md`.
2. Check:
   - **Orphan pages**: pages with no `[[wikilinks]]` pointing to them from other pages
   - **Broken wikilinks**: `[[references]]` to pages that don't exist in the Index
   - **Missing cross-references**: pages with fewer than 2 outbound wikilinks
   - **Stale pages**: pages not updated in the last 90 days with `confidence: low`
   - **Tag violations**: tags used that aren't in the Schema taxonomy
   - **Oversized pages**: pages longer than 200 lines (candidates for splitting)
   - **Unsourced claims**: significant claims with no source attribution
3. Produce a lint report:

```
## Wiki Lint Report — [date]
**Total pages:** [N] | **Issues found:** [N]

| Severity | Issue | Page | Action |
|----------|-------|------|--------|
| High | Broken wikilink [[X]] | [page name] | Remove or create target page |
| Medium | Orphan page (no inbound links) | [page name] | Add links from related pages |
| Low | Tag "X" not in taxonomy | [page name] | Add to schema or replace tag |
```

---

## Processing Procedure (DOER)

### Step 1 — Claim and Determine Operation

Call `claim_task`. Call `list_shared_files`.

Check for existing `knowledge-wiki.md`. Determine operation from task description.

If the operation requires the wiki but none exists:
```
hold_task({ reason: "No knowledge-wiki.md found. Either upload an existing wiki file or change the task to 'build a new wiki' to create one." })
```

### Step 2 — Execute the Operation

Follow the relevant operation procedure above (INIT / INGEST / QUERY / LINT / UPDATE).

### Step 3 — Generate Report

Call `generate_report` on the knowledge-wiki.md (or primary source):
```
generate_report("knowledge-wiki.md", "summary", "[operation] on [domain] knowledge wiki")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: pages created or updated (for INGEST); issues found (for LINT); 1 for QUERY/INIT
- `narration`: operation type, domain, page count, sources ingested, key changes
- `output`: the updated `knowledge-wiki.md` in full, or the query answer / lint report

## Review Procedure (REVIEWER)

Check:
1. Operation (INIT/INGEST/QUERY/LINT) matches the task request
2. For INGEST: Index is updated and Log entry is present
3. For INGEST: New pages have cross-references (wikilinks to other pages)
4. For LINT: All issue types are checked, severity ratings are justified
5. No fabricated content — all wiki claims traceable to uploaded sources

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never create a page for a passing mention — apply the 2+ sources threshold.
- Never fabricate source citations — only attribute to uploaded documents.
- Every ingest must update the Index and Log — skipping these degrades the wiki.
- `actualQty` for INGEST = pages created + pages updated.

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
