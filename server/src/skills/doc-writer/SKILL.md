---
name: doc-writer
description: >
  This skill should be used when the user asks to "write a research paper",
  "draft an academic paper", "write a technical paper", "produce a research report",
  "draft a white paper", "write a literature review", "draft a methodology section",
  "write a findings section", "produce a paper for submission",
  "help me write a research paper", "draft a conference paper",
  or "write a technical research document".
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

# Research / Technical Paper Writer Skill

## Purpose

Drafts structured academic or technical papers and research documents from
uploaded materials — data files, notes, literature sources, methodology
descriptions, or partial drafts. Covers the full paper lifecycle: contribution
framing, section drafting, literature integration, and revision. Works with any
research domain, not just ML/AI.

## Core Principles

1. **Every paper needs one contribution sentence.** Before drafting anything,
   articulate: "This paper contributes X, evidenced by Y, which matters because Z."
   If this cannot be stated, the paper is not ready to write.
2. **Never fabricate citations.** Only cite sources present in uploaded files.
   Mark gaps explicitly as `[CITATION NEEDED — provide source]`.
3. **Paper is a story.** Every section must serve the central contribution.
   Results that don't connect to the contribution belong in an appendix.
4. **Draft first, refine after.** Produce complete section drafts; flag
   uncertainties inline rather than blocking on them.

## Standard Paper Structure

```
Abstract (150–250 words)
1. Introduction
2. Related Work / Literature Review
3. Method / Approach
4. Results / Findings
5. Discussion
6. Conclusion
References
Appendix (optional)
```

Adapt for the specific paper type (see below).

## Paper Type Reference

| Type | Key differences |
|------|----------------|
| Empirical research | Needs: hypothesis, experimental design, statistical results |
| Survey / literature review | Needs: taxonomy, coverage criteria, comparison tables |
| Technical report / white paper | Needs: executive summary, practical recommendations |
| Position paper | Needs: clear thesis, counter-argument treatment |
| Case study | Needs: context, intervention, outcomes, generalisation |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Assess Materials

Call `claim_task`. Call `list_shared_files`.

Look for:
- Existing draft sections (`.md`, `.txt`, `.docx` export)
- Data / results files (`.csv`, `.json`)
- Literature sources or notes
- Methodology description
- Target venue or format requirements

If no materials are uploaded beyond the task description:
```
hold_task({ reason: "No source materials found. Upload data files, notes, existing draft sections, or literature sources to proceed." })
```

Log the materials inventory:
```
log_event({ eventType: "PROGRESS", message: "Paper materials assessed",
  payload: { hasDraft: [true/false], hasData: [true/false], hasLiterature: [true/false], paperType: "[type]" }})
```

### Step 2 — Frame the Contribution

Read all uploaded materials. State the one-sentence contribution:

```
Contribution: [This paper proposes/demonstrates/shows/reviews X,
evidenced by Y, which addresses Z.]
```

If the contribution cannot be clearly derived from the materials, log a hold:
```
hold_task({ reason: "Cannot determine the paper's contribution from uploaded materials. Please clarify: what is the one key thing this paper shows or argues?" })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Contribution framed",
  payload: { contribution: "[one sentence]" }})
```

### Step 3 — Draft Sections

Draft sections in this order (unless a specific section is requested):
Abstract → Introduction → Related Work → Method → Results → Discussion → Conclusion

For each section:

**Abstract** (draft last, but placeholder here):
```
[Drafted after all sections are complete]
```

**Introduction:**
```
## 1. Introduction

[Hook: why this topic matters — 1 paragraph]

[Problem statement: what gap or challenge exists — 1 paragraph]

[This paper: "In this paper, we [contribution sentence]." — 1 sentence]

[Contributions list:
- We [specific contribution 1]
- We [specific contribution 2]
- We [specific contribution 3]]

[Paper structure: "The remainder of the paper is organised as follows..." — 1 paragraph]
```

**Related Work:**
```
## 2. Related Work

[Organise by theme/approach, not chronologically]

### 2.1 [Theme 1]
[Group related works and contrast with this paper's approach]
[CITATION NEEDED where sources not provided]

### 2.2 [Theme 2]
...

[Close with: "Unlike prior work, this paper [differentiator]."]
```

**Method:**
```
## 3. Method

### 3.1 Problem Formulation
[Define the problem formally or semi-formally]

### 3.2 Approach
[Core technical or methodological description]

### 3.3 Implementation Details (if applicable)
[Specific parameters, tools, or configurations used]
```

**Results:**
```
## 4. Results

### 4.1 Experimental Setup (for empirical papers)
[Dataset, baselines, evaluation metrics]

### 4.2 Main Results
[Present findings. Use tables for numeric comparisons.
Every result must connect to a specific claim from the contribution.]

| Condition | Metric 1 | Metric 2 | Notes |
|-----------|---------|---------|-------|
| [baseline] | [value] | [value] | — |
| [proposed] | [value] | [value] | [improvement] |

### 4.3 Analysis
[Explain why the results look the way they do]
```

**Discussion:**
```
## 5. Discussion

### 5.1 Implications
[What do the findings mean for the field?]

### 5.2 Limitations
[Be specific — what can't this work do, and why?]

### 5.3 Future Work
[Concrete next steps, not vague directions]
```

**Conclusion:**
```
## 6. Conclusion
[Restate contribution in different words — 1 sentence]
[Key findings — 2–3 bullets or short paragraph]
[Broader significance — 1 sentence]
```

**Abstract (drafted last):**
```
## Abstract
[Context — 1 sentence: why this matters]
[Gap — 1 sentence: what was missing]
[This paper — 1–2 sentences: what we do and how]
[Key result — 1–2 sentences: headline finding with numbers if available]
[Conclusion — 1 sentence: what this means]
```

Log each completed section:
```
log_event({ eventType: "PROGRESS", message: "Section drafted",
  payload: { section: "[name]", wordCount: [N], citationsNeeded: [N] }})
```

### Step 4 — Flag Gaps

After drafting all sections, produce a gap list:

```
## Gaps Requiring Input
| # | Section | What is missing | Priority |
|---|---------|----------------|---------|
| 1 | Related Work | Citation for [claim] | High |
| 2 | Results | Data for [metric] not in uploaded files | High |
| 3 | Method | Clarification needed: [specific question] | Medium |
```

### Step 5 — Generate Report

Call `generate_report` on the primary data or source file:
```
generate_report("[primary data file]", "both", "research paper draft support")
```

### Step 6 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of sections drafted
- `narration`: paper type, contribution sentence, sections drafted, citation gaps, word count estimate
- `output`: complete paper draft as markdown

## Review Procedure (REVIEWER)

Check:
1. Contribution sentence is stated explicitly
2. All standard sections are present (or explicitly scoped out)
3. `[CITATION NEEDED]` markers are used consistently — no invented citations
4. Tables and results are derived from uploaded data, not fabricated
5. Gap list identifies remaining work

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never invent citations — use `[CITATION NEEDED — provide source]` for unverified references.
- Never fabricate numeric results — derive all numbers from uploaded data files.
- If a section cannot be drafted without missing information, draft a placeholder with `[REQUIRES: ...]` inline.
- `actualQty` = number of distinct sections drafted.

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
