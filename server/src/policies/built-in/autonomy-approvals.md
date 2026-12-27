---
id: autonomy-approvals
name: Autonomy and approvals
description: Controls authority mode, autonomous windows, maker-checker separation, and human checkpoints.
version: 1
managementState: MANAGED_ELSEWHERE
controlPlane: Mission authority, Personas, schedules, and Audit Queue
enforcementPoints: ["Agent governance", "Task-status policy", "Human checkpoints", "Reviewer actions"]
---
# Autonomy and approvals

## Rules

- Respect the authority mode resolved for every action.
- Require human approval for configured high-risk mutations.
- Preserve maker-checker separation for review decisions.

## Agent instructions

- Do not treat the ability to call a capability as approval to exceed Mission authority.
- Stop at an approval gate and present the decision, impact, and evidence needed by the approver.
- Never approve work produced by the same Persona when maker-checker separation applies.
