---
name: environment-planner
description: >
  This skill should be used when the agent needs to "set up the environment",
  "install a tech stack", "install dependencies", "fix a missing package",
  "install Python packages", "install npm packages", "install system packages",
  "set up Python", "repair the venv", "provision the environment for a task",
  or when any ImportError, ModuleNotFoundError, or "command not found" error
  appears during code execution.
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [environment, python, npm, apt, setup, admin]
    category: infrastructure
    toolset: environment_admin
---

# Environment Planner

Provision any tech stack the agent needs using a three-step loop: inspect → plan → execute. The DSPy planner reasons about what to install; TypeScript executes safely.

## When to use

- An import or require fails at runtime.
- The task requires a package not in the current pip freeze.
- The task calls a CLI tool (`ffmpeg`, `pandoc`, `git`, etc.) that is absent.
- The venv is broken or pip is missing.

## Procedure

1. Call `environment_setup` with `action: "inspect"`. Save the full output as `envState`.

2. Call `environment_setup` with `action: "plan"`, passing:
   - `taskDescription` — what the agent is trying to accomplish.
   - `requiredPackages` — Python imports, npm modules, or CLI tools the task needs (from code or error messages).
   - `currentEnvState` — the `envState` output from step 1.
   - `previousErrors` — any prior ImportError / ModuleNotFoundError text (empty on first attempt).

   The planner returns `commands` (ordered shell list), `reasoning`, and `verificationCommand`.

3. Review the `commands` list. If any command looks wrong or overly broad, you may trim or reorder before proceeding.

4. Call `environment_setup` with `action: "execute"`, passing:
   - `commands` — the list from step 2.
   - `verificationCommand` — from step 2 (runs after all commands to confirm success).
   - `timeoutMs` — increase to 600000 for large installs (e.g. PyTorch, CUDA wheels).

5. Check `result.succeeded`. If `false`:
   - Read `result.stoppedAt` to find which command failed.
   - Read `result.commandResults[N].stderr` for the error.
   - Call `environment_setup` with `action: "plan"` again, passing the stderr as `previousErrors`. The planner will adjust.
   - Repeat from step 4 with the new commands.

6. Once `result.succeeded` is true and `verification.exitCode === 0`, proceed with the original task.

## Notes on the planner

The planner (a DSPy ChainOfThought module) knows all major package managers: pip, npm, apt, cargo, gem, go, conda. It decides which to use based on the task context and the current environment state. You do not need to specify which package manager to use — the planner infers it.

When GEPA has accumulated enough execution traces, it runs `gepa_optimize.py` to compile optimized prompts for the planner. Optimized weights load automatically — the agent does not need to do anything differently.

## Example

```
environment_setup { action: "inspect" }
→ { pipFreeze: "...", npmGlobal: "...", aptPackages: "..." }

environment_setup {
  action: "plan",
  taskDescription: "Parse PDF invoices and export totals to Excel",
  requiredPackages: "pdfplumber, openpyxl",
  currentEnvState: "<inspect output>",
  previousErrors: ""
}
→ {
    commands: [
      "/app/shared/<orgId>/.venv/bin/pip install pdfplumber openpyxl"
    ],
    reasoning: "pdfplumber and openpyxl are absent from pip freeze. Both are pure Python so pip is sufficient.",
    verificationCommand: "python3 -c 'import pdfplumber, openpyxl'"
  }

environment_setup {
  action: "execute",
  commands: ["/app/shared/<orgId>/.venv/bin/pip install pdfplumber openpyxl"],
  verificationCommand: "python3 -c 'import pdfplumber, openpyxl'"
}
→ { succeeded: true, verification: { exitCode: 0 } }
```
