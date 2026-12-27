---
id: evidence-retention
name: Evidence and retention
description: Controls runtime evidence, audit events, session snapshots, provenance, and retained outputs.
version: 1
managementState: PLATFORM_ENFORCED
controlPlane: Agent events, audit ledger, session snapshots, and workspace outputs
enforcementPoints: ["Tool event publisher", "Policy evidence recorder", "Audit log", "Session sealing"]
---
# Evidence and retention

## Rules

- Persist governed tool requests, results, blocks, and approval checkpoints.
- Retain the effective policy and verified evidence with the session.
- Reject unverified evidence for policy-gated completion.

## Agent instructions

- Record evidence only after the supporting capability or validator has actually succeeded.
- Keep provenance clear between source inputs, generated outputs, validation artifacts, and approvals.
- Do not fabricate a success marker, audit event, validation result, or approval.
