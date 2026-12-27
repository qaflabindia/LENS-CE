---
name: document-coauthoring
description: >
  This skill should be used when the user asks to "help write a document",
  "co-author a report", "draft a document together", "help create a proposal",
  "collaborative document writing", "write an SOP with me", "help draft a policy",
  "write a business case", "help structure a document", "iterative document drafting",
  or "review and refine a draft document".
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

# Document Co-Authoring Skill

## Purpose

Guides the production of high-quality business documents through a structured
three-stage collaborative workflow: context gathering → section-by-section drafting
→ reader perspective review. Covers SOPs, business cases, proposals, policies,
reports, and any document where quality depends on iteration.

## The Three-Stage Workflow

### Stage 1 — Context Gathering

Before writing anything, gather everything needed to close knowledge gaps.

**Inputs to collect:**
- Document purpose: why is this document needed, what decision does it support?
- Target reader: who will read it, what do they already know?
- Required sections: what must the document include?
- Tone and constraints: formal/informal, page limit, brand requirements?
- Reference materials: are there existing drafts, source files, or examples to build from?

If reference materials are available in the shared folder:
- Call `list_shared_files` → `read_shared_file` on each relevant file
- Log what was ingested:
  ```
  log_event({ eventType: "PROGRESS", message: "Reference materials loaded",
    payload: { files: ["[name1]", "[name2]"], keyInsights: "[brief summary]" }})
  ```

Ask clarifying questions for anything that is unclear. Do not proceed to Stage 2
until you can answer: who is this for, what is it about, and what does success look like?

### Stage 2 — Structured Drafting

Draft the document section by section. Do not produce the full document in one pass.

**For each section:**
1. State the section title and its purpose in one sentence.
2. Ask the user for any section-specific inputs or preferences before drafting it.
3. Draft the section.
4. Offer 1–2 alternative approaches or phrasings for key paragraphs.
5. Wait for feedback before moving to the next section.

**Section drafting rules:**
- Match the vocabulary and terminology the user has provided — never substitute with more "polished" synonyms if the user's terms are intentional.
- Flag assumptions explicitly: `**[ASSUMPTION: … — confirm before finalising]**`
- Flag gaps explicitly: `**[MISSING: … — needs input from user]**`
- Keep sentences under 25 words. One idea per sentence.
- Do not repeat content across sections — if something was said in the overview, do not restate it in the body.

Log each section completion:
```
log_event({ eventType: "PROGRESS", message: "Section drafted: [title]",
  payload: { sectionNumber: [N], wordCount: [N], openAssumptions: [N] }})
```

**After all sections are drafted:**
Consolidate into a single document with consistent heading levels, formatting, and tone.
Resolve all open assumptions (if the user has addressed them) or flag unresolved ones.

### Stage 3 — Reader Perspective Review

Before submitting, read the completed document as the target reader described in Stage 1.

Ask the following questions internally:
1. Can I understand this document without context from the author?
2. Is every claim supported by evidence or data?
3. Are there any sections that assume knowledge the target reader would not have?
4. Is the conclusion clear and actionable?
5. Does the document answer the "so what?" question?

Log the review findings:
```
log_event({ eventType: "PROGRESS", message: "Reader review complete",
  payload: { issuesFound: [N], openAssumptions: [N], wordCount: [N] }})
```

Make final edits. If significant issues are found, loop back to Stage 2 for those sections.

### Step 4 — Submit

Claim the task at the very start with `claim_task`. Log progress after each stage.

Call `submit_task` with:
- `actualHours`: total time spent across all stages
- `actualQty`: number of documents produced (usually 1)
- `narration`: document title, purpose, target reader, section count, word count, open assumptions (if any)
- `output`: the complete final document as clean markdown

## Writing Style Reference

**Structure:**
- Use `# Title`, `## Section`, `### Subsection` for heading hierarchy
- Use `-` for bullet lists; never nest more than two levels
- Use numbered lists only for sequential steps
- Use `> [!NOTE]` for callouts and key notes

**Tone by document type:**
| Type | Tone | Sentence style |
|------|------|---------------|
| SOP / Policy | Formal, imperative | Short directives: "Do X before Y." |
| Business case | Formal, persuasive | Evidence-first: data → insight → recommendation |
| Proposal | Professional, confident | Active voice, concrete outcomes |
| Report | Neutral, factual | Past tense for findings; present for recommendations |
| Executive summary | Direct, concise | No jargon; one insight per paragraph |

**Common mistakes to avoid:**
- Burying the key point in the middle of a long paragraph
- Using passive voice to hide who is responsible
- Listing more than 5 bullets per slide/section (group into categories instead)
- Using jargon that the target reader would not recognise

## Review Procedure (REVIEWER)

Check:
1. All required sections (from task description) are present
2. No open assumptions remain unresolved in the output
3. Document is addressed to the correct audience (tone/vocabulary match)
4. All claims are supported or flagged as assumptions

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Tool Signatures

```
claim_task()
  → { ok: boolean, taskId: string }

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
