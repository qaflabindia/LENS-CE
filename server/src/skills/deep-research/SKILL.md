---
name: deep-research
description: >
  This skill should be used when the user asks to "do deep research on this topic",
  "synthesize multiple sources on this subject", "research this topic thoroughly",
  "produce a comprehensive research report", "research and synthesize these documents",
  "deep dive into this topic from multiple sources", "produce a research brief",
  "analyse multiple documents on this topic", "synthesize findings from these sources",
  "produce a thorough research report from these files", "research this comprehensively",
  or "produce a multi-source research synthesis".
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

# Deep Research Skill

## Purpose

Synthesizes findings across three or more uploaded source documents into a
comprehensive research report. Identifies consensus, divergence, evidence
gaps, and produces a structured analytical output with executive summary,
thematic analysis, and conclusions. Distinct from `research-synthesize`
(which produces a structured academic synthesis); this skill produces a
thorough, readable research brief.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If fewer than 2 source documents:
```
hold_task({ reason: "Deep research requires at least 2 source documents. Upload research papers, reports, articles, or other source materials on the topic." })
```

Extract from each source:
- Source type (paper / article / report / dataset / notes)
- Key claims or findings
- Date / recency
- Credibility signals (publication, author, methodology)

Log:
```
log_event({ eventType: "PROGRESS", message: "Sources loaded",
  payload: { sourceCount: [N], topics: ["[topic1]", "[topic2]"] }})
```

### Step 2 — Synthesize

Identify:
- **Consensus** — claims supported by multiple sources
- **Divergence** — claims where sources disagree
- **Unique insights** — claims from only one source (flag as lower confidence)
- **Evidence gaps** — questions the sources raise but do not answer

### Step 3 — Produce Research Report

```
# Deep Research Report — [Topic]
**Sources:** [N] | **Date:** [today]
**Source types:** [papers / articles / reports / mix]

---

## Executive Summary
[5–8 sentences: what the research shows, the strongest conclusions,
the key open questions, and the confidence level of the findings]

---

## Source Overview
| # | Source | Type | Date | Key contribution |
|---|--------|------|------|----------------|
| 1 | [title or filename] | [type] | [date] | [what this source uniquely contributes] |

---

## Thematic Analysis

### Theme 1: [Theme title]
**Consensus:** [What multiple sources agree on]
**Evidence:** [Which sources — cite by number from table above]
**Confidence:** High / Medium / Low

**Divergence (if any):** [Where sources disagree and why]

---

### Theme 2: [Theme title]
[Same structure]

---

### Theme 3: [Theme title]
[Same structure]

---

## Key Findings
| Finding | Sources | Confidence |
|---------|---------|-----------|
| [finding] | [source numbers] | High / Medium / Low |

## Evidence Gaps
| Gap | Why it matters | What would resolve it |
|-----|---------------|----------------------|
| [open question] | [relevance] | [type of evidence needed] |

## Conclusions
[3–5 clear, evidence-backed conclusions from the synthesis.
State confidence level for each.]

## Limitations
- [Source coverage limitation]
- [Recency limitation]
- [Any known bias in the sources]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Research report produced",
  payload: { themes: [N], findings: [N], gaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "both", "deep research — [topic]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of sources synthesized
- `narration`: topic, source count, themes identified, key findings, evidence gaps
- `output`: complete research report as markdown

## Review Procedure (REVIEWER)

Check:
1. All uploaded sources are cited in the Source Overview table
2. Consensus and divergence are distinguished — not merged
3. Evidence gaps section is present
4. Confidence levels are used consistently and appropriately
5. No fabricated findings — all claims traced to source numbers

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate findings or cite sources not in the uploaded files.
- Unique-source claims must be flagged as lower confidence.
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
