---
name: skillopt-runtime
description: >
  This skill should be used when the agent needs to improve its own task procedure,
  recover from repeated execution failures, optimize a SKILL.md after observing
  trajectories, prevent regression across recurring runs, or turn runtime lessons
  into reusable LENS skills.
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [self-evolution, skill-optimization, recovery, governance]
    category: lens-agent-runtime
    related_skills: [skill-optimiser, doer, reviewer]
    evolution:
      mutable_sections: [Optimization Loop, Recovery Protocol, Skill Update Rules]
      immutable_sections: [Purpose, Governance Boundaries]
---
# SkillOpt Runtime

## Purpose

Optimize LENS skill documents from observed execution trajectories without changing model weights or hardcoding task-specific data. Treat each skill as the agent's prompt weights: improve the procedure, validate the update, and preserve the maker-checker governance boundary.

Use this skill when a task fails, repeats a bad tool call, misses a required capability, or reveals a reusable domain procedure that should be discoverable on future runs.

## Optimization Loop

1. Roll out: execute the current task with the active skill instructions and record the trajectory through `log_event`, `heartbeat`, tool results, and final output.
2. Reflect: inspect failures and successes. Identify the exact instruction gap, missing capability discovery, bad recovery rule, or ambiguous output contract.
3. Aggregate: group similar issues into a small set of skill edits. Do not create one-off fixes tied to filenames, clients, or dates.
4. Select: apply only the highest-impact edits that reduce repeat failure. Use a small edit budget unless repeated failures show a systemic gap.
5. Update: patch an existing broad skill with `skill_manage` when one exists. Create a new skill only when no current skill covers the task class.
6. Gate: validate the updated skill against the current failure and at least one adjacent scenario. If validation is weak, log the candidate update and hold for human review instead of silently changing behavior.
7. Remember: record durable lessons through `skill_manage` and session memory so future occurrences inherit the improved procedure.

## Recovery Protocol

- On the first failed tool call, read the returned error and repair the next call.
- On the second same-shape failure, stop repeating the call. Use `discover_capabilities`, `skills_list`, or a lower-risk inspection tool to find another path.
- Before a third same-shape failure, emit a `heartbeat` explaining the recovery path and change the actual tool input or tool choice.
- Use `hold_task` only when no available capability can satisfy the step or governance requires human input.
- If a task-specific script is needed, prefer a minimal script that processes current inputs and writes evidence. Never assume file contents without `list_shared_files` and an appropriate read or validation step.
- When using `code_write_file`, include `filePath` and the complete `content` in the same call. If the content is too large, write a smaller focused script instead of sending an empty content field.

## Skill Update Rules

- Always call `skills_list` before creating a skill; patch an existing domain skill when possible.
- Keep learned procedures provider-agnostic and capability-registry aligned.
- Do not encode private data, one customer name, one task id, one date, or one filename as a general skill rule.
- Preserve existing skill intent. Improve clarity, recovery, trigger phrases, and output contracts.
- Include a concise validation note in the task narration or output when a skill update was made.

## Governance Boundaries

- Do not bypass LENS task state transitions.
- Do not perform reviewer decisions as a Doer.
- Do not mutate skills after a failed run unless the failure cause is understood from trajectory evidence.
- Do not optimize only for task completion if it reduces auditability, evidence quality, or maker-checker separation.
