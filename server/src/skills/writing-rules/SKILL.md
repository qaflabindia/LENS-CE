---
name: writing-rules
description: >
  This skill should be used when the user asks to "check this writing for quality",
  "enforce writing rules on this document", "review this text for clarity",
  "apply writing standards to this content", "check this for plain language",
  "review this writing against our style guide", "check this for passive voice",
  "enforce our writing guidelines on this", "review this for readability",
  "check this document against writing rules", "improve this writing quality",
  "apply plain language principles to this", "enforce tone and style on this text",
  or "review this content against our writing standards".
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

# Writing Rules Skill

## Purpose

Reviews uploaded text documents against writing quality standards. Identifies
violations across clarity, conciseness, tone, grammar, and readability.
Produces a structured review with specific line-level findings and a revised
version of flagged sections. Can apply a custom style guide if uploaded.

## Default Writing Rules

| Rule | What it checks |
|------|---------------|
| Clarity | Sentences over 25 words; nested clauses; ambiguous pronouns |
| Active voice | Passive constructions that can be rewritten actively |
| Plain language | Jargon, unnecessary complexity, bureaucratic phrases |
| Conciseness | Redundant phrases, filler words, throat-clearing openers |
| Tone | Consistent formality level; hostile or dismissive language |
| Precision | Vague quantifiers ("many", "some", "soon"); weasel words |
| Structure | Missing topic sentences; paragraphs > 5 sentences |
| Consistency | Inconsistent capitalisation, terminology, or formatting |

## Tone Profiles

| Profile | Characteristics | When to apply |
|---------|----------------|--------------|
| Professional | Formal, third-person where appropriate, precise | Business reports, legal, formal comms |
| Conversational | First/second person, shorter sentences, contractions OK | Help docs, onboarding, UX copy |
| Technical | Precise, dense acceptable, passive voice sometimes OK | API docs, specs, engineering |
| Executive | Crisp, conclusion-first, no throat-clearing | Board reports, leadership comms |

Apply the tone profile from the task description. Default to Professional.

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.
If a style guide file is uploaded alongside the text, read it first and
derive additional rules from it.

If no text content:
```
hold_task({ reason: "No text provided. Upload the document to review, and optionally a style guide to check against." })
```

Determine:
- **Tone profile** — from task description or style guide
- **Strictness** — light-touch (major issues only) or thorough (all violations)
- **Output format** — annotated findings, revised text, or both

Log:
```
log_event({ eventType: "PROGRESS", message: "Writing review started",
  payload: { toneProfile: "[profile]", wordCount: [N], hasStyleGuide: [true/false] }})
```

### Step 2 — Review and Produce Findings

```
# Writing Review — [Document title or filename]
**Tone profile:** [profile] | **Word count:** [N] | **Review date:** [today]

## Overall Assessment
**[CLEAN / MINOR ISSUES / NEEDS REVISION / MAJOR REVISION REQUIRED]**
[1–2 sentences: top issue and overall writing quality]

## Rule Violations
| # | Rule | Location | Issue | Severity | Suggestion |
|---|------|---------|-------|---------|-----------|
| 1 | [rule] | [para N / section] | [specific issue] | HIGH/MEDIUM/LOW | [fix] |

## Severity Summary
| Severity | Count |
|---------|-------|
| HIGH (clarity / meaning affected) | [N] |
| MEDIUM (quality reduced) | [N] |
| LOW (polish / preference) | [N] |

---

## Detailed Findings

### HIGH severity

#### [H1] [Short title]
**Rule violated:** [rule]
**Original:**
> [quoted text]

**Issue:** [specific explanation]

**Revised:**
> [rewritten version]

---

### MEDIUM severity

[Same format, abbreviated where appropriate]

---

### LOW severity / Suggestions
| # | Location | Original | Suggestion |
|---|---------|---------|-----------|
| 1 | [location] | [phrase] | [alternative] |

---

## Positive Patterns
- [Writing patterns done well — worth preserving]

## Style Guide Compliance (if guide uploaded)
| Rule from guide | Status | Violations |
|----------------|--------|-----------|
| [rule] | ✅ Compliant / ❌ Violated | [N violations] |

---

## Summary Statistics
| Metric | Value | Target |
|--------|-------|--------|
| Avg sentence length | [N words] | ≤ 20 words |
| Passive voice % | [N%] | < 10% |
| Jargon instances | [N] | Minimise |
| Readability level | [grade or description] | [target from task] |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Writing review complete",
  payload: { high: [N], medium: [N], low: [N], overallRating: "[rating]" }})
```

### Step 3 — Generate Report

```
generate_report("[document file]", "both", "writing review — [document title]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total violations found
- `narration`: document type, tone profile, HIGH count, MEDIUM count, overall rating, top issue
- `output`: complete writing review as markdown

## Review Procedure (REVIEWER)

Check:
1. Overall rating is consistent with the violation counts
2. HIGH findings include both original text and a specific revision
3. Style guide compliance section present if a guide was uploaded
4. Positive patterns noted — not purely critical
5. No invented violations

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Never rewrite the entire document — flag and revise only the specific violations.
- Revisions must preserve the author's intended meaning.
- `actualQty` = total violations across all severity levels.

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
