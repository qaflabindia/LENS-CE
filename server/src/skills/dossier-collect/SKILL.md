---
name: dossier-collect
description: >
  This skill should be used when the user asks to "compile a dossier on this",
  "build a profile for this company", "collect research on this person",
  "produce a dossier from these sources", "compile information about this entity",
  "build a research profile on this organisation", "gather a structured profile",
  "compile background research on this subject", "produce a research dossier",
  "collect and organise information about this topic into a profile",
  "build a competitive intelligence dossier",
  or "compile a structured profile from these documents".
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

# Research Dossier Skill

## Purpose

Compiles a structured research profile (dossier) about a specific entity —
a company, organisation, person, technology, or topic — from uploaded source
documents. Extracts, organises, and cross-references information into a
consistent profile format. Distinct from `deep-research` (thematic synthesis
across sources); this skill focuses on building a complete, navigable profile
of a single subject.

## Dossier Types

| Type | Key sections |
|------|-------------|
| Company / Organisation | Overview, financials, products, leadership, news, risks |
| Person | Background, career, expertise, public positions, relationships |
| Technology / Product | Overview, capabilities, limitations, adoption, comparisons |
| Topic / Market | Definition, key players, trends, challenges, outlook |
| Competitive | Landscape, player profiles, comparison matrix, differentiation |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If no source material:
```
hold_task({ reason: "No source material provided. Upload research documents, reports, articles, or other sources about the subject." })
```

Determine:
- **Subject** — who or what the dossier is about
- **Dossier type** — company / person / technology / topic / competitive
- **Purpose** — from task description (due diligence / competitive intel / background check / research brief)

Log:
```
log_event({ eventType: "PROGRESS", message: "Dossier subject identified",
  payload: { subject: "[name]", type: "[type]", sources: [N] }})
```

### Step 2 — Compile the Dossier

Extract relevant information from each source and organise by section.
Note the source for each data point.

### Step 3 — Produce the Dossier

```
# Research Dossier — [Subject Name]
**Type:** [Company / Person / Technology / Topic / Competitive]
**Purpose:** [from task description]
**Compiled:** [today] | **Sources:** [N]

---

## Profile at a Glance
| Field | Value | Source |
|-------|-------|--------|
| [e.g. Founded / HQ / Revenue / Role / Category] | [value] | [source #] |

---

## Overview
[2–4 paragraph narrative profile of the subject.
Cite sources by number where key facts appear.]

---

## [Section specific to dossier type]

### Company — Products / Services
| Product / Service | Description | Market |
|------------------|-------------|--------|
| [product] | [description] | [target market] |

### Company — Leadership
| Name | Role | Background |
|------|------|-----------|
| [name] | [title] | [brief background] |

### Company — Financials (if available)
| Metric | Value | Date |
|--------|-------|------|
| Revenue | [value] | [year] |

### Person — Career Timeline
| Period | Role | Organisation | Key activities |
|--------|------|-------------|----------------|
| [year–year] | [title] | [org] | [what they did] |

### Technology — Capability Matrix
| Capability | Supported | Notes |
|-----------|-----------|-------|
| [capability] | ✅ / ❌ / ⚠️ Partial | [detail] |

### Technology — Comparison
| Aspect | [Subject] | [Competitor A] | [Competitor B] |
|--------|----------|---------------|---------------|
| [aspect] | [value] | [value] | [value] |

---

## Key Developments / News
| Date | Event | Significance |
|------|-------|-------------|
| [date] | [event] | [why it matters] |

---

## Risks / Red Flags (if applicable)
| Risk | Evidence | Severity |
|------|---------|---------|
| [risk] | [source #] | HIGH/MEDIUM/LOW |

---

## Information Gaps
| Gap | Why it matters |
|-----|---------------|
| [missing information] | [relevance to the dossier purpose] |

---

## Source Index
| # | Source | Type | Date | Reliability |
|---|--------|------|------|------------|
| 1 | [filename or title] | [type] | [date] | High / Medium / Low |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Dossier compiled",
  payload: { subject: "[name]", sections: [N], gaps: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "both", "research dossier — [subject]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of source documents used
- `narration`: subject, dossier type, sources used, sections completed, gaps identified
- `output`: complete dossier as markdown

## Review Procedure (REVIEWER)

Check:
1. Every fact traceable to a source number in the Source Index
2. Information Gaps section present
3. No unverified claims presented as facts
4. Risk section present if context suggests due diligence purpose
5. Profile at a Glance table populated

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate facts, quotes, or data not in uploaded sources.
- PII handling: if the subject is a private individual (not a public figure), flag sensitive fields.
- `actualQty` = number of source documents used to compile the dossier.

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
