---
name: research-synthesize
description: >
  This skill should be used when the user asks to "synthesize these research findings",
  "produce a literature synthesis", "synthesize these papers",
  "produce a structured synthesis of this research", "synthesize the findings from these studies",
  "create a research synthesis report", "produce a comparative analysis of these findings",
  "synthesize these research notes into a report", "combine these findings into a synthesis",
  "produce an academic synthesis from these papers",
  "systematically synthesize these research documents",
  or "produce a structured review of these findings".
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

# Research Synthesis Skill

## Purpose

Produces a structured academic-style synthesis from uploaded research papers,
studies, reports, or notes. Applies systematic synthesis methodology: source
inventory, concept mapping, finding comparison, and narrative construction.
Distinct from `deep-research` (broad research brief) and `dossier-collect`
(single-subject profile); this skill produces a rigorous structured synthesis
aligned with literature review standards.

## Synthesis Methods

| Method | When to apply | Output |
|--------|--------------|--------|
| Narrative synthesis | Heterogeneous sources, qualitative focus | Thematic narrative with citations |
| Tabular comparison | Comparable studies with similar variables | Comparison matrix |
| Concept map synthesis | Building a conceptual framework | Taxonomy or model |
| Meta-finding synthesis | Quantitative studies with similar metrics | Aggregated findings table |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If no source material:
```
hold_task({ reason: "No research sources provided. Upload papers, studies, reports, or research notes." })
```

Extract from each source:
- Research question or purpose
- Methodology (if stated)
- Key findings or claims
- Limitations (if stated)
- Date / publication context

Determine synthesis method from source types and task description.

Log:
```
log_event({ eventType: "PROGRESS", message: "Sources inventoried",
  payload: { sourceCount: [N], synthesisMethod: "[method]" }})
```

### Step 2 — Map Concepts and Findings

Before writing, identify:
- Recurring concepts across sources
- Variables or metrics that appear in multiple sources
- Contradictions or tension points
- Methodological differences that affect comparability

### Step 3 — Produce Synthesis

```
# Research Synthesis — [Topic / Research Question]
**Sources:** [N] | **Method:** [synthesis method] | **Date:** [today]

---

## Research Question / Synthesis Objective
[The specific question this synthesis addresses]

---

## Source Inventory
| # | Source | Type | Year | Methodology | Quality |
|---|--------|------|------|------------|---------|
| 1 | [title/filename] | [paper/report/study] | [year] | [method] | High/Medium/Low |

---

## Conceptual Framework

### Key Concepts Identified
| Concept | Defined by | Definition used in synthesis |
|---------|-----------|------------------------------|
| [concept] | Source [N] | [working definition] |

### Relationship Map
[Describe how the key concepts relate to each other in plain prose.
Use a markdown table or nested list if a hierarchy exists.]

---

## Synthesis of Findings

### [Theme / Dimension 1]
[Synthesized narrative of what sources collectively say about this theme.
Cite sources inline as [Source N].]

**Comparison:**
| Source | Finding | Strength of evidence |
|--------|---------|---------------------|
| [Source 1] | [finding] | Strong / Moderate / Weak |
| [Source 2] | [finding] | Strong / Moderate / Weak |

**Synthesis conclusion:** [What we can conclude, and at what confidence]

---

### [Theme / Dimension 2]
[Same structure]

---

## Contradictions and Tensions
| Issue | Source(s) supporting | Source(s) opposing | Resolution or explanation |
|-------|---------------------|-------------------|--------------------------|
| [claim] | [source numbers] | [source numbers] | [how to reconcile or why they diverge] |

---

## Aggregate Findings (tabular, if applicable)
| Variable / Metric | Source 1 | Source 2 | Source 3 | Synthesis |
|-----------------|---------|---------|---------|----------|
| [variable] | [value] | [value] | [value] | [aggregated] |

---

## Gaps and Future Directions
| Gap | Why it matters | What evidence would resolve it |
|-----|---------------|-------------------------------|
| [gap] | [significance] | [study type or data needed] |

---

## Conclusions
[3–6 conclusions derived from the synthesis.
Each must cite the supporting evidence.]

## Methodological Limitations
- [Limitation of this synthesis — e.g. source count, recency, geographic scope]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Synthesis complete",
  payload: { themes: [N], contradictions: [N], conclusions: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "both", "research synthesis — [topic]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of sources synthesized
- `narration`: topic, source count, synthesis method, themes, contradictions found, key conclusions
- `output`: complete synthesis as markdown

## Review Procedure (REVIEWER)

Check:
1. All sources in the Source Inventory are cited in the synthesis
2. Contradictions section is present — no synthesis is perfectly harmonious
3. Conclusions are numbered and each cites supporting evidence
4. Methodological Limitations section present
5. No fabricated findings or citation numbers

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate findings or cite sources not in the uploaded files.
- Contradictions must be reported, not smoothed over.
- `actualQty` = number of source documents synthesized.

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
