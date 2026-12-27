---
name: content-design
description: >
  This skill should be used when the user asks to "review this content design",
  "apply content design principles to this", "review the information architecture",
  "check this UX copy", "review this microcopy", "apply plain language to this UI",
  "review this content for accessibility", "check this content hierarchy",
  "review this onboarding content", "apply content design standards to this",
  "review this help documentation for content design", "check this UI copy",
  "review error messages for content design", "audit this content for clarity and structure",
  or "apply content design principles to this user interface text".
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

# Content Design Skill

## Purpose

Reviews and improves uploaded content against content design principles:
information architecture, plain language, content hierarchy, microcopy quality,
accessibility of language, and user-centred framing. Covers UI copy, help
documentation, onboarding flows, error messages, and long-form user-facing
content. Produces annotated findings and revised copy suggestions.

## Content Design Principles

| Principle | What it means | What to check |
|-----------|--------------|--------------|
| User-centred language | Write for the user's goal, not the system's state | "File saved" → "Your changes are saved" |
| Information hierarchy | Most important content first; secondary content after | Headlines bury the lede; CTAs at the bottom |
| Progressive disclosure | Show only what the user needs at this step | Wall of text when only 2 fields are relevant |
| Plain language | Everyday words; no jargon without explanation | Technical terms in UI; legal language in forms |
| Actionable labels | Buttons and links say what they do | "Submit" → "Create account"; "Click here" → "Download report" |
| Consistent terminology | Same concept, same word, always | "Save" vs "Store" vs "Keep" for the same action |
| Error message quality | Explain what went wrong; what to do next | "Error 500" or "Invalid input" alone |
| Accessibility of language | Readable at an appropriate level; no ableist language | Reading level; idioms that don't translate |
| Tone and voice | Consistent brand voice; appropriate for context | Casual tone on critical error screens |
| Content completeness | Users have what they need to act | Missing step explanations, context, or consequences |

## Content Types

| Type | Specific checks |
|------|----------------|
| UI microcopy | Button labels, field labels, placeholder text, tooltips |
| Error messages | Cause + consequence + action (all three required) |
| Onboarding | Sequential clarity, jargon-free, step count stated |
| Help / documentation | Correct heading hierarchy, task-oriented, searchable |
| Forms | Field labels, validation messages, required vs optional clarity |
| Empty states | Helpful prompt, not just "No data found" |
| Email / notification | Subject line clarity, preview text, single CTA |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each.

Content sources accepted:
- UI copy exported as text or JSON
- Help articles or documentation
- Onboarding flow scripts
- Error message lists
- Content design brief or style guide

If no content:
```
hold_task({ reason: "No content provided. Upload the UI copy, documentation, or content to review." })
```

Determine:
- **Content type** — from files or task description
- **Audience** — who uses this content (end users / developers / admins)
- **Custom style or voice guide** — if uploaded

Log:
```
log_event({ eventType: "PROGRESS", message: "Content design review started",
  payload: { contentType: "[type]", wordCount: [N], audience: "[audience]" }})
```

### Step 2 — Review and Produce Findings

```
# Content Design Review — [Document / Feature / Screen Name]
**Content type:** [type] | **Audience:** [audience] | **Review date:** [today]

## Overall Assessment
**[STRONG / NEEDS REFINEMENT / NEEDS SIGNIFICANT WORK]**
[2 sentences: top strength and top issue]

## Findings

### Information Architecture
| # | Location | Issue | Severity | Revision |
|---|---------|-------|---------|---------|
| 1 | [section / screen] | [issue] | HIGH/MEDIUM/LOW | [revised copy] |

### Language and Clarity
| # | Original | Issue | Severity | Revised |
|---|---------|-------|---------|--------|
| 1 | "[original text]" | [issue] | HIGH/MEDIUM/LOW | "[revised text]" |

### Microcopy (buttons, labels, placeholders)
| # | Element | Original | Issue | Revised |
|---|---------|---------|-------|--------|
| 1 | [button/label] | "[text]" | [issue] | "[revised]" |

### Error Messages
| # | Error | Assessment | Revised (cause + action) |
|---|-------|-----------|--------------------------|
| 1 | "[message]" | Missing: [cause/action/both] | "[revised: X happened. Y to fix it.]" |

### Accessibility and Inclusion
| # | Issue | Location | Recommendation |
|---|-------|---------|---------------|
| 1 | [reading level / ableist term / idiom] | [location] | [fix] |

---

## Severity Summary
| Severity | Count |
|---------|-------|
| HIGH (blocks user understanding or action) | [N] |
| MEDIUM (creates friction or confusion) | [N] |
| LOW (polish / preference) | [N] |

---

## Positive Patterns
- [What is working well — preserve these]

---

## Recommendations (priority order)
1. [Most impactful change — specific, actionable]
2. [Next change]
3. [Third change]
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Content design review complete",
  payload: { high: [N], medium: [N], low: [N], contentType: "[type]" }})
```

### Step 3 — Generate Report

```
generate_report("[content file]", "both", "content design review — [feature/screen]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: total content issues found
- `narration`: content type, audience, HIGH count, top issue, overall assessment
- `output`: complete content design review as markdown

## Review Procedure (REVIEWER)

Check:
1. Error messages reviewed against the cause + action standard
2. Revised copy suggestions are specific — not just "make it clearer"
3. Positive patterns noted alongside issues
4. Recommendations are prioritised
5. All content types in the uploaded file are reviewed

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (DOC_OPS_V1)

- Revisions must preserve the author's intended meaning and brand voice.
- Never rewrite content wholesale — revise specific findings only.
- `actualQty` = total content issues found across all categories.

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
