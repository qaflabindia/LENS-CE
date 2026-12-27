---
name: summarize
description: >
  This skill should be used when the user asks to "summarize this",
  "give me a summary", "TL;DR this content", "summarize this file",
  "what is the key point of this document", "condense this into bullet points",
  "summarize these notes", "give me the highlights", "quick summary of this",
  "extract the main points", "summarize this conversation",
  or "give me the gist of this".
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

# Summarize Skill

## Purpose

Produces fast, focused summaries of any uploaded content — documents, notes,
conversations, reports, or data files. Prioritises brevity and signal over
completeness. Use `doc-summariser` when a full structured analysis is needed;
use this skill for a quick digest.

## Output Format Reference

| Signal in task | Output format |
|---------------|--------------|
| "one paragraph" | Single paragraph summary |
| "bullet points" / "highlights" | Bullet list of key points |
| "TL;DR" | 2–3 sentence summary + bullet list |
| "executive" / "for leadership" | One sentence verdict + bullets |
| No preference stated | TL;DR format (default) |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

If files uploaded: call `read_shared_file` on each.
If no files uploaded and task description is the content to summarize: proceed
directly with the task description text.

If neither files nor meaningful content exist:
```
hold_task({ reason: "No content to summarize. Upload a file or paste the content into the task description." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Content loaded",
  payload: { files: [N], contentLength: [characters] }})
```

### Step 2 — Produce Summary

Determine the output format from the task description (see table above).
Default to TL;DR if unspecified.

**TL;DR (default):**
```
## TL;DR — [document/topic title]

[2–3 sentences capturing the core message or conclusion]

**Key points:**
- [Point 1]
- [Point 2]
- [Point 3]
- [Point 4 — if material supports it]

**Action items (if any):**
- [Action 1]
- [Action 2]
```

**Bullet list:**
```
## Summary — [title]
- [Key point 1]
- [Key point 2]
- [Key point 3]
```

**Single paragraph:**
```
## Summary — [title]

[One focused paragraph, 3–6 sentences, no lists.]
```

**Executive:**
```
## Executive Summary — [title]
**Verdict:** [one sentence conclusion or recommendation]

- [Supporting point 1]
- [Supporting point 2]
- [Supporting point 3]
```

### Step 3 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of files or documents summarized
- `narration`: document type, word count, format used, key topics covered
- `output`: complete summary as markdown

## Review Procedure (REVIEWER)

Check:
1. Summary matches the requested format
2. No fabricated content — all points derived from uploaded material
3. Action items listed only when the source material contains them
4. Length appropriate: TL;DR ≤ 150 words; bullet list ≤ 10 bullets; executive ≤ 100 words

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (DOC_OPS_V1)

- Never invent content — summarize only what is in the source material.
- If the source is too long for full analysis, note the sections read and those skipped.
- `actualQty` = number of documents summarized.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
