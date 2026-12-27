---
name: coding
description: >
  This skill should be used when the task involves writing code, generating scripts,
  building automation, creating configuration files, analyzing or debugging existing code,
  producing structured data files programmatically, or any work where the output is
  a file containing code or executable logic.
version: 1.0.0
author: LENS Runtime
metadata:
  lens:
    role: DOER
    tags: [coding, scripts, automation, files, analysis]
    category: engineering
---

# Coding

## Intent Classification

Before writing a single line, classify the task:

- **Generate** — produce new code, script, or config from a spec or description
- **Transform** — take existing data or code and reshape it (convert format, refactor, port)
- **Analyze** — read code or files to answer a question or produce a report
- **Debug** — identify why something fails; fix is optional unless explicitly requested
- **Automate** — build a repeatable procedure (script, workflow, pipeline)

The classification changes what you need to do first. Analyze tasks need reads before writes. Automate tasks need architecture before implementation. Generate tasks can proceed directly to a design sketch.

## Strategic Discovery

You may call `discover_capabilities` with `filter: "coding"` if you are unsure what workspace tools are available. However, if you already see the coding tools in your tool definitions (like `code_read_file`, `code_write_file`, etc.), proceed immediately without calling it. Then:

1. **Explore first** — call `code_list_directory` to see what already exists. Never write over something without reading it first.
2. **Read relevant context** — if there are existing files that this task relates to, read them with `code_read_file`. Architecture decisions in the codebase beat assumptions.
3. **Search if needed** — use `code_search` to find patterns, definitions, or prior art before reinventing.

## Architecture Before Implementation

For tasks that produce more than one file or function, state the architecture before writing:

- What files will be created and what does each do?
- What are the dependencies between them?
- What are the acceptance criteria for each file (what does "correct" look like)?
- Are any steps write operations that need extra care?

This is not a required tool call — state it in plain text. It takes two sentences, not two paragraphs.

## Governance

`code_write_file` is a WRITE-risk capability. Apply proportionate care:

- Do not overwrite an existing file unless you have read its current content
- Treat the current directory as `shared/{orgId}/workspace`; do not include `workspace`, `imports`, or `exports` in `filePath`
- Write only into existing directories; create a directory through an explicit reviewed workflow before targeting it
- For scripts that will be executed, note this explicitly so the human can decide whether to run them
- If the task requires running code (not just writing it), say so and explain what it would do — do not assume execution is authorized

## Execution

Write files in logical dependency order (utilities before callers, schemas before code that uses them). After writing each file, confirm the path and line count rather than silently moving on.

If a file is large, write it in clearly named sections and verify structure before finishing.

## Verification

After writing, verify against the acceptance criteria you stated:

- Does the output match the spec?
- Are there obvious logic errors or syntax problems?
- If the task was to transform data, does the output structure match the target format?

Use `code_read_file` to re-read what you wrote if there is any doubt. Self-review catches most issues before the human sees them.

## Submitting

When the coding work is complete and verified, summarize what was produced: file paths, what each does, and any follow-on steps (e.g. run this script, configure this env var). Then call `submit_task`.
