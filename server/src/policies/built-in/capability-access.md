---
id: capability-access
name: Capability access
description: Controls which capabilities are visible and executable for a Persona, role, and Mission state.
version: 1
managementState: MANAGED_ELSEWHERE
controlPlane: Personas, role grants, and Capability Registry
enforcementPoints: ["Prompt tool index", "Capability discovery", "Governance gate", "Capability executor"]
---
# Capability access

## Rules

- Use only capabilities exposed in the current session.
- Respect Persona, role, organisation, and Mission-state grants.
- Reject unknown or unavailable capabilities before execution.

## Agent instructions

- Treat the current capability index as an allowlist, not as a sample list.
- Do not invent tool names or attempt to bypass a hidden or denied capability.
- If a required capability is unavailable, explain the blocked requirement and request an authorized path.
