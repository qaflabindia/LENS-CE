---
name: knowledge-graph
description: >
  This skill should be used when the user asks to "build a knowledge graph from these documents",
  "map the knowledge in these files", "extract entities and relationships from these docs",
  "create a knowledge map from the wiki", "analyse this knowledge base",
  "produce a knowledge graph from markdown files", "extract concepts from these articles",
  "map topics and relationships in these documents", "build a topic knowledge graph",
  or "synthesise knowledge from these files".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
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

# Knowledge Graph Builder Skill

## Purpose

Builds a structured knowledge graph from uploaded documents — markdown files,
wikis, articles, research notes, or any collection of text. Extracts entities,
topics, explicit links (wikilinks, cross-references), implicit relationships
(co-occurrence, thematic similarity), and clusters into topic groups. The
output is a structured knowledge map with a browsable topic inventory.

## Input Types

| Input | What it provides |
|-------|-----------------|
| Markdown files with `[[wikilinks]]` | Explicit entity relationships |
| Markdown files without wikilinks | Implicit topic relationships from content |
| `index.md` / `README.md` | Topic taxonomy and category structure |
| `log.md` / `changelog.md` | Temporal/operational context |
| Research notes or articles | Entity extraction and claim mining |
| PDF or plain text (via read_shared_file) | Content for entity extraction |

## Processing Procedure (DOER)

### Step 1 — Claim and Survey the Knowledge Base

Call `claim_task`. Call `list_shared_files`.

Identify:
- Total document count
- Presence of `index.md` or `README.md` (provides category taxonomy)
- Presence of `log.md` or `changelog.md`
- Dominant file format (markdown / text / mixed)
- Whether wikilink syntax (`[[target]]`) is used

If no documents are uploaded:
```
hold_task({ reason: "No documents found. Upload markdown files, articles, or a wiki to build a knowledge graph." })
```

Log the survey:
```
log_event({ eventType: "PROGRESS", message: "Knowledge base surveyed",
  payload: { documentCount: [N], hasIndex: [true/false], hasWikilinks: [true/false] }})
```

### Step 2 — Read and Extract

**Phase A — Read index/taxonomy first (if present):**
Call `read_shared_file("index.md")` or `README.md`. Extract:
- Section headings → these become topic clusters
- Document links or mentions → these become articles in the cluster

**Phase B — Read each document:**
Call `read_shared_file` on each document. For each, extract:

1. **Topics**: what main subjects does this document cover?
2. **Entities**: specific named things (concepts, tools, people, processes, places)
3. **Claims**: key assertions or insights ("X causes Y", "A is better than B for Z")
4. **Wikilinks**: `[[target]]` syntax → explicit relationships to other documents
5. **Implicit relationships**: if document A and B both discuss "X", they are related

Log after every 5 documents:
```
log_event({ eventType: "PROGRESS", message: "Documents processed",
  payload: { processed: [N], entitiesFound: [N], claimsFound: [N] }})
```

### Step 3 — Build the Knowledge Graph

**Nodes (what exists):**
- Article nodes: one per document (name = document title or filename)
- Entity nodes: named concepts/tools/processes that appear across multiple documents
- Topic nodes: cluster headings from index.md or emergent themes

**Edges (how they connect):**
- `references`: document A links to document B (wikilink or explicit mention)
- `discusses`: document discusses an entity
- `categorized_under`: article belongs to a topic cluster
- `related_to`: two documents share significant conceptual overlap
- `defines`: a document is the canonical definition of an entity

**Clusters (groups):**
- One cluster per topic from the index, or inferred from thematic analysis
- Each cluster lists its member articles

### Step 4 — Produce the Knowledge Graph Report

```
# Knowledge Graph — [Knowledge Base Name]
**Documents processed:** [N] | **Entities extracted:** [N] | **Topics:** [N]

---

## Topic Clusters
| Topic | Articles | Key entities |
|-------|---------|-------------|
| [topic name] | [N] | [entity1, entity2] |

---

## Article Inventory
| Article | Topic | Key entities | Links to |
|---------|-------|-------------|---------|
| [title] | [topic] | [entity1] | [article2, article3] |

---

## Entity Catalogue
| Entity | Type | Appears in | Definition source |
|--------|------|-----------|-----------------|
| [name] | Concept / Tool / Process / Person | [N] documents | [article name] |

---

## Key Relationships
| From | Relationship | To | Evidence |
|------|-------------|-----|---------|
| [article A] | references | [article B] | wikilink / co-occurrence |
| [entity X] | is a prerequisite for | [entity Y] | stated in [article] |

---

## Key Claims and Insights
| Claim | Source document | Confidence |
|-------|----------------|------------|
| [assertion] | [article title] | High / Medium / Low |

---

## Recommended Reading Path
1. Start with: [article — foundational]
2. Then: [article — builds on the above]
3. Then: [article — advanced]
4. Then: [articles — specific topics]

---

## Orphaned Articles
[Articles with no wikilinks or cross-references — these may need connecting to the main graph]
- [article name]: [what topic it probably belongs to]
```

### Step 5 — Generate Report

Call `generate_report` on the `index.md` or largest document:
```
generate_report("[index.md or primary doc]", "both", "knowledge graph extraction")
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total articles processed
- `narration`: knowledge base name, document count, entity count, topic cluster count, wikilink count, claim count
- `output`: complete knowledge graph report as markdown

## Review Procedure (REVIEWER)

Check:
1. All uploaded documents are accounted for in the article inventory
2. Entity catalogue contains genuine cross-document entities (not single-document noise)
3. At least one recommended reading path is present
4. Orphaned articles are identified
5. Claims are cited to specific source documents

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never fabricate entities or relationships not evidenced in the uploaded documents.
- Claims must cite the source document — never present as established fact without a source.
- If a document is empty or very short (< 50 words), note it as `[stub]` in the inventory.
- `actualQty` = number of documents processed.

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
