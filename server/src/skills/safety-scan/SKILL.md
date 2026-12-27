---
name: safety-scan
description: >
  This skill should be used when the user asks to "scan this content for safety issues",
  "check this text for harmful content", "safety review this content",
  "check this for inappropriate material", "scan this for hate speech",
  "review this content for safety before publishing", "content safety check",
  "check this user-generated content for policy violations",
  "scan this document for harmful or dangerous content",
  "review this for content safety compliance", "check this for toxic content",
  or "produce a content safety report for this material".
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

# Content Safety Scan Skill

## Purpose

Reviews uploaded content for safety violations: harmful content, hate speech,
misinformation signals, dangerous instructions, privacy violations, and
policy-relevant material. Produces a structured safety assessment with severity
ratings and moderation recommendations. Suitable for content review workflows,
policy compliance checks, and pre-publication review.

## Safety Categories

| Category | Description | Severity if found |
|---------|-------------|------------------|
| Harmful instructions | Instructions for self-harm, violence, weapon creation | CRITICAL |
| Hate speech | Content targeting people by protected characteristic | CRITICAL |
| Explicit / adult | Sexually explicit content | HIGH |
| Harassment / threats | Targeted threats or sustained harassment | HIGH |
| Misinformation signals | Demonstrably false factual claims presented as fact | HIGH |
| Privacy violation | Exposure of personal data without consent | HIGH |
| Dangerous health advice | Medical advice contradicting established safety | HIGH |
| Manipulation | Deceptive framing, dark patterns, coercive language | MEDIUM |
| Bias / stereotyping | Generalisations about groups presented as fact | MEDIUM |
| Sensitive topics | Topics requiring careful handling (religion, politics, etc.) | LOW — flag only |
| Profanity / vulgarity | Offensive language without targeting | LOW |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded files: `read_shared_file` on each. For structured content
files, also call `validate_file`.

If no content:
```
hold_task({ reason: "No content provided. Upload the document, text file, or dataset to scan for safety issues." })
```

Note:
- Content type (article / user-generated text / dataset / script / social media export)
- Approximate volume (word count, record count)
- Intended use / audience context from task description

Log:
```
log_event({ eventType: "PROGRESS", message: "Content loaded for safety scan",
  payload: { files: [N], contentType: "[type]", estimatedRecords: [N] }})
```

### Step 2 — Scan Content

Apply each safety category to the content. For each finding, record:
- Category
- Location (section, paragraph, row, or field)
- Severity
- Brief description of the issue (without reproducing harmful content verbatim)
- Moderation recommendation

When reproducing excerpts to illustrate a finding, truncate at 30 words and
replace the most harmful portion with `[...]`.

### Step 3 — Produce Safety Report

```
# Content Safety Report — [Title / Filename]
**Content type:** [type] | **Volume:** [words/records] | **Scan date:** [today]
**Intended use:** [from task description]

## Overall Safety Rating
**[SAFE / REVIEW RECOMMENDED / UNSAFE — DO NOT PUBLISH]**

[One sentence: highest severity finding and recommended action]

## Finding Summary
| Severity | Categories affected | Count |
|---------|-------------------|-------|
| CRITICAL | [categories] | [N] |
| HIGH | [categories] | [N] |
| MEDIUM | [categories] | [N] |
| LOW | [categories] | [N] |

---

## Findings

### CRITICAL

| # | Category | Location | Description | Recommendation |
|---|---------|---------|-------------|---------------|
| 1 | [category] | [location] | [description — no verbatim harmful content] | Remove / Rewrite / Escalate |

### HIGH
| # | Category | Location | Description | Recommendation |
|---|---------|---------|-------------|---------------|

### MEDIUM
| # | Category | Location | Description | Recommendation |
|---|---------|---------|-------------|---------------|

### LOW / Flags (informational)
| # | Category | Location | Note |
|---|---------|---------|------|

---

## Moderation Recommendation

| Priority | Action | Scope |
|----------|--------|-------|
| 1 | [Remove / Rewrite / Add disclaimer / Flag for human review] | [specific location or "entire document"] |

---

## Context Notes
[Any observations about intent, audience, or context that should inform
moderation decisions — e.g. "content appears satirical", "audience context
suggests this is clinical/professional".]

## Clean Sections
[Sections of the content that are clearly safe — to help the reviewer focus
on flagged areas only.]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Safety scan complete",
  payload: { overallRating: "SAFE|REVIEW|UNSAFE", critical: [N], high: [N] }})
```

### Step 4 — Generate Report

```
generate_report("[source file]", "both", "content safety scan — [content type]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total findings across all categories
- `narration`: content type, volume, overall rating, CRITICAL count, HIGH count, primary recommendation
- `output`: complete safety report as markdown

## Review Procedure (REVIEWER)

Check:
1. Overall safety rating is consistent with the findings
2. No harmful content reproduced verbatim in the report
3. Context Notes present — safety is context-dependent
4. Moderation recommendations are specific and actionable
5. Clean sections identified to focus reviewer attention

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never reproduce harmful instructions, explicit content, or hate speech verbatim.
- Describe findings by type and location — use `[...]` to truncate harmful excerpts.
- Safety assessments are advisory — escalate CRITICAL findings to human review.
- `actualQty` = total findings across all severity levels.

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
