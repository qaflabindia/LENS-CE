---
name: coding-agent
description: >
  This skill should be used when the user asks to "write this code",
  "implement this feature", "code this function", "write a script for this",
  "implement this algorithm", "write the code for this specification",
  "build this module", "create a code implementation", "refactor this code",
  "fix this bug in the code", "review this code and suggest improvements",
  "write unit tests for this", "implement this interface",
  or "produce a code implementation from this spec".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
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

# Coding Agent Skill

## Purpose

Reads uploaded source code files and specifications, then produces code
implementations, refactors, bug fixes, or unit tests as markdown output.
Works with any programming language. Output is complete, runnable code
delivered as the task output — not executed.

## Operation Modes

| Mode | Trigger signal | Input |
|------|---------------|-------|
| IMPLEMENT | "write", "build", "implement", "create" | Spec file or task description |
| REFACTOR | "refactor", "clean up", "restructure" | Uploaded source code |
| FIX | "fix", "debug", "repair this bug" | Uploaded source code + bug description |
| TEST | "write tests", "unit tests", "test coverage" | Uploaded source code |
| REVIEW | "review", "code review", "suggest improvements" | Uploaded source code |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read all uploaded source files: call `read_shared_file` on each.
For data/config files, also call `validate_file`.

If no files and no specification in task description:
```
hold_task({ reason: "No code or specification provided. Upload source files, a spec document, or describe what to implement in the task description." })
```

Determine:
- **Operation mode** from the task description
- **Target language** — from uploaded files or task description
- **Scope** — what specifically must be produced

Log:
```
log_event({ eventType: "PROGRESS", message: "Coding task assessed",
  payload: { mode: "implement|refactor|fix|test|review", language: "[lang]", filesRead: [N] }})
```

### Step 2 — Produce Code Output

**IMPLEMENT:**
Produce a complete implementation based on the spec. Structure output as:
```
## Implementation — [feature/module name]
**Language:** [language] | **Purpose:** [what this implements]

### [filename.ext]
\`\`\`[language]
[full code implementation]
\`\`\`

### Usage
\`\`\`[language]
[minimal usage example]
\`\`\`

### Design decisions
- [Why X approach was chosen over Y]
- [Any assumptions made about the spec]
```

**REFACTOR:**
Produce the refactored code with a before/after diff summary:
```
## Refactor — [filename]

### Changes made
| Area | Before | After | Reason |
|------|--------|-------|--------|
| [function] | [old approach] | [new approach] | [why] |

### Refactored code
\`\`\`[language]
[full refactored code]
\`\`\`
```

**FIX:**
Identify the root cause and produce corrected code:
```
## Bug Fix — [filename]

### Root cause
[Explanation of what the bug is and why it occurs]

### Fix
\`\`\`[language]
[corrected code — full function or section]
\`\`\`

### What changed
[Specific line or logic that was changed and why]
```

**TEST:**
Produce a complete test suite:
```
## Test Suite — [module name]
**Framework:** [framework name or "language-native"] | **Coverage target:** [functions/methods tested]

\`\`\`[language]
[full test code]
\`\`\`

### Test inventory
| Test name | What it covers | Type |
|-----------|---------------|------|
| [test_name] | [behaviour tested] | unit / integration / edge case |
```

**REVIEW:**
Produce a structured code review:
```
## Code Review — [filename]
**Language:** [lang] | **Lines reviewed:** [N]

### Summary
[2–3 sentence overall assessment]

### Issues found
| Severity | Location | Issue | Recommendation |
|---------|---------|-------|---------------|
| High | [function/line] | [what is wrong] | [how to fix] |
| Medium | [location] | [issue] | [fix] |
| Low | [location] | [issue] | [fix] |

### Positive patterns
- [Good patterns worth preserving]

### Suggested improvements (non-issues)
- [Stylistic or structural suggestions]
```

Log after producing output:
```
log_event({ eventType: "PROGRESS", message: "Code output produced",
  payload: { mode: "[mode]", linesProduced: [N], issuesFound: [N] }})
```

### Step 3 — Validate

For IMPLEMENT and REFACTOR, perform a self-review check:
- All function signatures match the spec or original
- No undefined variables or missing imports noted
- Edge cases considered (null inputs, empty collections, error paths)

Flag any gaps explicitly:
```
// [REQUIRES: clarification on X before this section can be completed]
```

### Step 4 — Generate Report

```
generate_report("[primary source file]", "summary", "coding task — [mode]: [feature/module]")
```

### Step 5 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: lines of code produced (IMPLEMENT/REFACTOR/FIX/TEST) or issues found (REVIEW)
- `narration`: mode, language, files read, what was produced, key design decisions or issues found
- `output`: complete code output as markdown

## Review Procedure (REVIEWER)

Check:
1. Code is complete — no placeholder stubs unless flagged with `[REQUIRES: ...]`
2. Language is consistent with uploaded files or task description
3. REVIEW mode: severity ratings are justified
4. TEST mode: tests cover both happy path and error cases
5. No invented API calls or library functions that don't exist

On approval → `approve_task`. On rejection → `reject_task` with specific feedback.

## Constraints (TECH_OPS_V1)

- Never execute code — produce it as text output only.
- Never fabricate function signatures from files not uploaded.
- For IMPLEMENT without spec: produce the most defensible interpretation and state assumptions.
- `actualQty` = lines of code produced, or issues found for REVIEW mode.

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
