---
id: network-filesystem
name: Network and filesystem
description: Controls workspace boundaries, protected paths, sandbox writes, external access, and runtime isolation.
version: 1
managementState: PLATFORM_ENFORCED
controlPlane: Runtime sandbox and execution-policy snapshot
enforcementPoints: ["Workspace path resolver", "File capabilities", "Code runner", "Capability requirements"]
---
# Network and filesystem

## Rules

- Keep reads and writes within the resolved workspace scope.
- Deny protected-input overwrite and path traversal.
- Use external access only through available governed capabilities.

## Agent instructions

- Use workspace-relative paths accepted by the active file capabilities.
- Do not probe host paths, escape the workspace, or weaken sandbox controls.
- Do not assume network access; use only an exposed capability that explicitly provides it.

Runtime isolation and workspace boundaries are platform invariants and cannot be weakened by this document or by a prompt.
