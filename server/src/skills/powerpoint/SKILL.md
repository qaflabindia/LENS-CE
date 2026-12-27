---
name: powerpoint
description: >
  This skill should be used when the user asks to "create a presentation",
  "build a slide deck", "write slides for this topic", "draft a PowerPoint",
  "produce a deck from this content", "turn this document into slides",
  "create a pitch deck", "build a slide deck from this report",
  "design a presentation structure", "write speaker notes for slides",
  "extract content from this PowerPoint", "read this PPTX file",
  "convert this document to a presentation", "create a training deck",
  or "produce a slide-by-slide content plan".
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

# PowerPoint Creation and Content Planning Skill

## Purpose

Creates slide-by-slide content plans for new presentations and extracts structured
content from uploaded `.pptx` files. Produces complete markdown slide plans with
speaker notes, design guidance, and narrative flow — ready to be assembled in any
presentation tool. Distinct from `document-presentation` (which audits/reviews
existing decks); this skill **builds** new deck content from requirements.

## Two Modes

| Mode | When to use | Input |
|------|-------------|-------|
| **CREATE** | Build a new deck from a topic, document, or brief | Task description + optional source docs |
| **EXTRACT** | Read content from an uploaded `.pptx` | Uploaded `.pptx` file |

---

## Slide Design Principles

Apply these across all created decks — they determine whether a presentation
is memorable or forgettable:

1. **Dominance over equality** — every slide has one dominant visual element.
   Do not distribute space evenly; let one thing command the eye.
2. **One idea per slide** — a slide that says three things says nothing.
   If it needs a second point, it needs a second slide.
3. **Bold palette** — choose 2–3 colours: one dark background, one strong accent,
   one neutral. Apply consistently. Never use default grey-on-white.
4. **Visual motif** — a repeated shape, icon style, or layout pattern that unifies
   the deck. State this in the design notes.
5. **Dark / light contrast** — high contrast between text and background.
   Light text on dark: minimum contrast ratio 7:1.
6. **Speaker notes are a script, not bullet repetition** — notes expand on the
   slide, they do not repeat it.

---

## Slide Type Reference

| Slide type | Purpose | What to include |
|-----------|---------|----------------|
| Title | Open the deck | Headline + subtitle + optional visual motif description |
| Agenda | Set expectations | 3–5 section names only |
| Section break | Transition between topics | Section title + brief bridge sentence |
| Insight | Core point | One bold claim + supporting 2–3 data points or bullets |
| Data | Numbers / charts | Chart description + key takeaway callout |
| Quote | Testimony / authority | Full quote + attribution + source |
| Process / Steps | Sequence | Numbered steps, ideally ≤5 |
| Comparison | Two options or before/after | Side-by-side table |
| Case study | Evidence | Context → Problem → Action → Result (CPAR) |
| Call to action | Close / next steps | One clear ask + contact or link |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Assess

Call `claim_task`. Call `list_shared_files`.

Determine mode:
- If a `.pptx` file is uploaded → **EXTRACT mode**
- If a `.docx`, `.pdf`, `.txt`, `.md`, or `.csv` is uploaded → **CREATE mode** (use uploaded file as source material)
- If no files → **CREATE mode** (use task description only)

If no files and task description is too vague to build a deck:
```
hold_task({ reason: "Topic is unclear. Provide a topic, audience, goal, and any source materials (document, data file, or notes) to build the presentation from." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Presentation task assessed",
  payload: { mode: "create|extract", sourceFiles: [N], topic: "[from task]" }})
```

---

### Step 2A — EXTRACT Mode (uploaded .pptx)

Call `read_shared_file` on the `.pptx` file.

Extract and structure:
- Total slide count
- Each slide: title, body bullets, speaker notes (if present)
- Any tables, chart labels, or data callouts visible in the text

Produce:

```
## Extracted Deck — [filename]
**Slides:** [N] | **Extracted:** [date]

### Slide Inventory
| # | Type | Title | Key content |
|---|------|-------|------------|
| 1 | Title | [title] | [subtitle] |
| 2 | Insight | [title] | [bullets summarised] |
...

### Full Slide Content

#### Slide 1 — [title]
**Body:**
[bullet content]

**Speaker notes:**
[notes text or "(none)"]

---
```

Log:
```
log_event({ eventType: "PROGRESS", message: "PPTX extracted",
  payload: { slideCount: [N], notesPresent: [true/false] }})
```

Then skip to Step 4 (Generate Report).

---

### Step 2B — CREATE Mode

Read any uploaded source files with `read_shared_file`.

Determine:
- **Audience** — from task description (executives, developers, customers, students, investors)
- **Goal** — inform / persuade / train / pitch / update
- **Tone** — formal / conversational / urgent / inspirational
- **Length** — derive from task; default: 10–15 slides for a standard deck, 5–8 for a brief, 20–25 for training
- **Deck type** — match to one of: Pitch deck / Status report / Training deck / Briefing / Proposal / Case study

Log:
```
log_event({ eventType: "PROGRESS", message: "Deck parameters set",
  payload: { audience: "[audience]", goal: "[goal]", deckType: "[type]", targetSlides: [N] }})
```

---

### Step 3 — Produce the Slide Plan (CREATE Mode)

Output the complete slide-by-slide plan:

```
# Presentation: [Title]
**Audience:** [audience] | **Goal:** [goal] | **Slides:** [N]
**Design notes:** [palette description] · [visual motif] · [dominant element style]

---

## Slide Plan

### Slide 1 — Title
**Type:** Title
**Headline:** [main title]
**Subtitle:** [supporting line]
**Dominant element:** [full-bleed background image / bold headline / logo]
**Speaker notes:**
[Opening line to say aloud. State the deck's purpose in one sentence.]

---

### Slide 2 — Agenda
**Type:** Agenda
**Sections:**
1. [Section A]
2. [Section B]
3. [Section C]
**Speaker notes:**
[Brief statement of what the audience will leave knowing or able to do.]

---

### Slide [N] — [Section break: Topic A]
**Type:** Section break
**Title:** [section name]
**Bridge:** [one sentence connecting previous section to this one]
**Speaker notes:**
[Transition sentence spoken aloud.]

---

### Slide [N] — [Insight title]
**Type:** Insight
**Headline:** [bold one-line claim]
**Supporting points:**
- [Point 1]
- [Point 2]
- [Point 3]
**Dominant element:** [large statistic / icon / callout]
**Speaker notes:**
[Expand on why this matters. Connect to audience's context. ~3–5 sentences.]

---

### Slide [N] — [Data title]
**Type:** Data
**Headline:** [what the data shows — not the chart label]
**Chart description:** [bar chart / line graph / table — describe what it shows]
**Key callout:** [single number or finding to highlight]
**Speaker notes:**
[Narrate the story in the data, not the axes. What should they remember?]

---

### Slide [N] — Call to Action
**Type:** Call to action
**Ask:** [one clear ask]
**Supporting detail:** [contact / link / next step]
**Speaker notes:**
[State the ask plainly. Invite a specific response — question, decision, follow-up meeting.]

---

## Design Summary

| Element | Specification |
|---------|--------------|
| Background | [dark colour hex or description] |
| Accent colour | [bold colour hex or description] |
| Neutral | [light colour for text/secondary] |
| Visual motif | [repeated shape or icon style] |
| Headline font | [bold weight, large — sans-serif recommended] |
| Body font | [regular weight, legible at distance] |
| Image style | [photography / illustration / icon-only] |

## Slide Count Summary
| Section | Slides |
|---------|--------|
| Opening (title + agenda) | 2 |
| [Section A] | [N] |
| [Section B] | [N] |
| Close (CTA) | 1 |
| **Total** | **[N]** |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Slide plan complete",
  payload: { slideCount: [N], sections: [N], deckType: "[type]" }})
```

---

### Step 4 — Generate Report

Call `generate_report` on the primary source file if one was uploaded, or skip if task-description-only:
```
generate_report("[source filename or 'presentation-plan']", "both", "slide deck — [topic]")
```

---

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of slides planned (CREATE) or extracted (EXTRACT)
- `narration`: mode (create/extract), deck type, audience, goal, slide count, design palette summary
- `output`: complete slide plan or extraction as markdown

---

## Review Procedure (REVIEWER)

Check:
1. Every slide has a type, headline, and speaker notes
2. Speaker notes expand on the slide — they do not repeat the bullets verbatim
3. Design summary is present for CREATE mode
4. Slide count matches the declared total
5. No fabricated data — all numbers sourced from uploaded files
6. EXTRACT mode: slide count matches the filename (verify rough consistency)

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

---

## Constraints (DOC_OPS_V1)

- Never recommend specific presentation software — the output is software-agnostic markdown.
- Never fabricate statistics or data — use only content from uploaded source files.
- If source material is insufficient for a section, write `[CONTENT NEEDED — describe what goes here]`.
- Speaker notes must be written as complete sentences, not bullets.
- `actualQty` = number of distinct slides in the plan or extraction.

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
