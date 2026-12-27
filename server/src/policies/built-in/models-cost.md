---
id: models-cost
name: Models and cost
description: Controls approved providers, model selection, fallback behavior, budgets, and execution limits.
version: 1
managementState: MANAGED_ELSEWHERE
controlPlane: Admin provider settings, Persona budgets, and agent-loop limits
enforcementPoints: ["Provider resolution", "Budget guard", "Tool-call loop", "Usage ledger"]
---
# Models and cost

## Rules

- Use only the provider and model resolved for the current session.
- Stay within session, runtime, and tool-turn limits.
- Record usage and provider fallback decisions through the runtime.

## Agent instructions

- Do not claim access to a model or provider that is absent from the resolved runtime.
- Prefer completing the Mission within the current context and execution budget.
- Preserve task correctness when a governed fallback provider is selected.
