---
name: document-presentation
description: >
  This skill should be used when the user asks to "review a presentation",
  "analyse a PowerPoint file", "extract content from slides", "summarise a .pptx file",
  "review slide deck", "process a PowerPoint presentation", "extract slide notes",
  "check presentation structure", "review deck content", "summarise slide content",
  or "audit a presentation file".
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

# Presentation Operations Skill

## Purpose

Handles LENS tasks that involve reading, reviewing, auditing, or summarising
PowerPoint (.pptx) presentation files. Covers content extraction, slide structure
review, narrative flow assessment, and completeness checks against a brief.

## What .pptx Files Contain (Extraction Guide)

When a presentation is read via `read_shared_file`, slide content is extracted
as sequential text blocks. Key structural patterns:

- **Slide titles** — typically the largest text element; often on its own line
- **Body text** — bullet points following the title; indented sub-bullets marked with spaces
- **Speaker notes** — appear after slide body, often labelled `[Notes:]` or similar
- **Tables** — space-aligned columns; reconstruct as markdown pipe tables
- **Charts** — data may be partially extractable; otherwise appears as `[Chart]`
- **Image placeholders** — appear as `[Image]` or blank — note their presence

**Slide type recognition:**
- **Title slide**: company/presentation name + author + date
- **Agenda/ToC**: bulleted list of section names
- **Content slide**: title + 3–6 bullet points
- **Data slide**: title + table or chart
- **Conclusion/CTA**: summary points + next steps

## Processing Procedure (DOER)

### Step 1 — Claim the Task

Call `claim_task` immediately.

### Step 2 — Locate the File

Call `list_shared_files`. Identify the `.pptx` file from the task description.

If not found:
```
hold_task({ reason: "No .pptx file found in shared folder. Upload the presentation before processing." })
```

### Step 3 — Read and Map

Call `read_shared_file` with the filename.

Log the deck structure:
```
log_event({ eventType: "PROGRESS", message: "Presentation read", payload: {
  filename: "[name]",
  estimatedSlideCount: [N],
  hasSpeakerNotes: [true/false],
  hasDataSlides: [true/false],
  presentationType: "executive|technical|sales|training|other"
}})
```

### Step 4 — Perform the Requested Operation

**Full content extraction:**
Format each slide as:
```
## Slide [N]: [Title]
[Bullet point 1]
  [Sub-bullet if any]
[Bullet point 2]

**Notes:** [speaker notes if present]
```

**Structure and narrative review:**
- Map the slide flow: Opening → Context → Problem → Solution → Evidence → CTA
- Flag slides that break narrative flow or contain too much text (>6 bullet points)
- Identify slides that are missing (e.g. no clear problem statement, no supporting data)
- Check that title slide, agenda, and conclusion slides are present

Log each structural finding:
```
log_event({ eventType: "NOTE", message: "Narrative issue", payload: {
  slideNumber: [N],
  slideTitle: "[title]",
  issue: "[description]",
  recommendation: "[fix]"
}})
```

**Completeness check against brief:**
- Compare the task description (what the presentation should cover) against actual slide content
- Flag each missing topic as a gap with suggested slide title

**Content quality review:**
- Flag slides with no speaker notes (if notes are required by the task)
- Flag bullet points that are full sentences (should be phrases ≤10 words)
- Flag data slides with no chart title or axis labels (noted as `[Chart]` in extraction)
- Check that all claims in the deck have evidence (citations, data slides)

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of slides processed
- `narration`: filename, slide count, deck type, operation performed, key issues found
- `output`: full slide extraction or review report as markdown

## Output Format for Review Report

```
# Presentation Review — [Filename]
**Slide Count:** [N] | **Type:** [type] | **Has Speaker Notes:** [Y/N]

## Slide Inventory
| # | Title | Type | Notes? | Issues |
|---|-------|------|--------|--------|
| 1 | [title] | Title slide | N | — |
| 2 | [title] | Agenda | N | Missing presenter name |

## Narrative Flow Assessment
[Assessment of opening → problem → solution → evidence → CTA flow]

## Issues Found
| # | Slide | Issue | Severity |
|---|-------|-------|----------|
| 1 | 4 | 9 bullet points — too dense | Medium |
| 2 | 7 | Data claim with no supporting chart | High |

## Gaps vs Brief
| Required Topic | Present? | Suggested Slide |
|----------------|----------|----------------|
| [topic] | No | "Slide: [suggested title]" |
```

## Review Procedure (REVIEWER)

Check:
1. All slides are covered (slide count matches task description expectations)
2. Narrative flow is assessed
3. Issues are documented with slide numbers and severity
4. Output is structured and readable

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never fabricate slide content — only describe what was actually extracted.
- If chart data is not extractable, note `[Chart: data not extractable]` — do not estimate values.
- `actualQty` = number of slides, not pages.
- Speaker notes extraction depends on file format — if absent in extraction, state it as a limitation.

## Tool Signatures

```
list_shared_files()
  → { files: [{ name, size, uploadedAt }] }

read_shared_file(filename: string)
  → { content: string }

log_event(eventType: string, message?: string, payload?: object)
  → { ok: boolean }

hold_task(reason: string)
  → { ok: boolean, newStatus: 'ON_HOLD' }

submit_task(actualHours: number, actualQty: number, narration: string, output?: string)
  → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
