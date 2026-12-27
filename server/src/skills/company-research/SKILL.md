---
name: company-research
description: >
  This skill should be used when the user asks to "research this company",
  "compile a company profile", "do background research on this company",
  "produce a company research report", "research this organisation",
  "build a company intelligence report", "research this startup",
  "produce a competitive company profile", "do due diligence on this company",
  "compile background on this business", "research this company for a meeting",
  or "produce a company summary from these documents".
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

# Company Research Skill

## Purpose

Compiles a structured company intelligence profile from uploaded source
documents — annual reports, news articles, LinkedIn exports, Crunchbase/CB
Insights exports, filings, and press releases. Produces a decision-ready
company brief covering financials, products, leadership, competitive position,
and recent developments. Distinct from `dossier-collect` (general entity
profiling); this skill uses a company-specific template optimised for sales,
investment, partnership, and due diligence contexts.

## Research Profile Sections

| Section | What it covers | Sources that feed it |
|---------|---------------|---------------------|
| Company snapshot | Name, founded, HQ, stage, employees, revenue | Annual report, Crunchbase export |
| Business model | How they make money, key customers, pricing tier | Website text, investor docs |
| Products / services | What they sell, flagship product, differentiation | Product pages, press releases |
| Leadership | CEO and key execs, backgrounds, tenure | LinkedIn export, press releases |
| Financials | Revenue, growth, funding rounds, valuation | Annual report, Crunchbase |
| Market position | Industry, TAM claim, key competitors, differentiators | Analyst reports, filings |
| Recent news | Last 90 days of notable events | News exports |
| Risks / red flags | Legal issues, layoffs, exec departures, negative press | News, filings |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each.

If no files and no company name in task description:
```
hold_task({ reason: "No company information provided. Upload annual reports, news articles, Crunchbase/LinkedIn exports, or other research documents about the company." })
```

If only a company name (no files):
proceed in BRIEF mode — produce a research template noting all sections as
`[REQUIRES: source documents]` and guidance on what to upload per section.

Log:
```
log_event({ eventType: "PROGRESS", message: "Company research inputs assessed",
  payload: { company: "[name]", filesProvided: [N], mode: "full|brief" }})
```

### Step 2 — Compile the Profile

Extract and organise information by section. Note the source for key data points.

### Step 3 — Produce Company Report

```
# Company Research — [Company Name]
**Purpose:** [from task description: sales / investment / partnership / due diligence]
**Compiled:** [today] | **Sources:** [N]

---

## Snapshot
| Field | Value | Source |
|-------|-------|--------|
| Founded | [year] | [source] |
| HQ | [location] | [source] |
| Stage | [public / Series X / bootstrapped / PE-backed] | [source] |
| Employees | [range] | [source] |
| Revenue (last known) | [value or range] | [source] |
| Website | [if in source material] | — |

---

## Business Model
[2–3 sentences: how they make money, who pays, pricing model if known]

---

## Products / Services
| Product / Service | Description | Key differentiator |
|------------------|-------------|-------------------|
| [product] | [description] | [what makes it distinct] |

---

## Leadership
| Name | Role | Tenure | Background |
|------|------|--------|-----------|
| [name] | CEO | [years] | [1-line background] |

---

## Financials
| Metric | Value | Period | Source |
|--------|-------|--------|--------|
| Revenue | [value] | [FY/Q] | [source] |
| Funding raised | [total] | [cumulative] | [source] |
| Last round | [Series / amount / date] | — | [source] |
| Valuation | [value or "undisclosed"] | [date] | [source] |

---

## Market Position
**Industry:** [sector]
**Key competitors:** [Competitor A], [Competitor B], [Competitor C]
**Claimed differentiation:** [what they say makes them different]
**Analyst view (if available):** [any third-party market assessment]

---

## Recent Developments (last 90 days)
| Date | Event | Significance |
|------|-------|-------------|
| [date] | [event] | [why it matters for the research purpose] |

---

## Risks / Red Flags
| Risk | Evidence | Severity |
|------|---------|---------|
| [risk] | [source] | HIGH/MEDIUM/LOW |

*(If none found: "No significant risks identified in available sources.")*

---

## Information Gaps
| Section | What is missing | Suggested source |
|---------|----------------|-----------------|
| [section] | [missing info] | [Annual report / Crunchbase / LinkedIn] |

---

## Source Index
| # | File / Title | Type | Date |
|---|------------|------|------|
| 1 | [filename] | [type] | [date] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Company profile compiled",
  payload: { company: "[name]", sectionsCompleted: [N], gapsFound: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "both", "company research — [company name]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of source documents used
- `narration`: company name, purpose, sources used, key findings (revenue/stage/risk), gaps
- `output`: complete company profile as markdown

## Review Procedure (REVIEWER)

Check:
1. Snapshot table is complete (or gaps are noted)
2. All facts have a source reference
3. Risks section is present — even if empty with explanation
4. Information Gaps section present and specific
5. No fabricated financials or leadership details

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (RESEARCH_OPS_V1)

- Never fabricate revenue figures, funding amounts, or leadership details.
- If a field cannot be sourced, use `[Not available in provided sources]`.
- `actualQty` = number of source documents used.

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
