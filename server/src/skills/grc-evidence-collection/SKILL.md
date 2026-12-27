---
name: grc-evidence-collection
description: >
  This skill should be used when the user asks to "collect compliance evidence",
  "refresh evidence for a control", "attach evidence to a GRC control",
  "fulfil an evidence refresh task", "keep controls audit-ready",
  "gather proof for a compliance control", or "update expired evidence".
version: 1.0.0
domain: governance
metadata:
  lens:
    category: system
    tags: [grc, compliance, evidence]
---

# GRC Evidence Collection

Collect and attach evidence artifacts to compliance controls so their status
and framework coverage stay current. Evidence provenance is anchored on the
agentic ledger automatically.

## Workflow

1. Call `grc_query_posture` with `view: "controls"` to identify the target
   control and note its `id` and current `status`.
2. Call `grc_query_posture` with `view: "evidence"` to see what already exists
   for the control and which artifacts are `EXPIRING` or `EXPIRED`.
3. Produce or locate the artifact that demonstrates the control operating —
   an export, a report, a configuration snapshot, or a log extract. Use
   `read_shared_file` or `use_connector` when the artifact lives in a shared
   location or an external system.
4. Compute a SHA-256 hash of the artifact content when the content is
   available; pass it as `artifactHash` so the ledger receipt carries
   tamper-evidence for the exact bytes.
5. Call `grc_attach_evidence` with `controlId`, a descriptive `name`, the
   `uri` of the artifact when one exists, the `artifactHash`, and a
   `refreshIntervalDays` matching how often the underlying fact changes
   (quarterly exports → 90; annual reports → 365).
6. Confirm the result: the response carries the new evidence `state` and the
   `dltTxId` ledger anchor. Report both in the task submission.
7. When the work arrived as an assigned refresh task, call `submit_task` with
   a summary naming the evidence id and anchor so the reviewer can verify.

## Rules

- Never attach an artifact without stating what control behavior it proves.
- Prefer primary sources (system exports) over screenshots when both exist.
- Choose `refreshIntervalDays` honestly — an interval longer than the fact's
  real change cadence produces stale-but-green evidence, which is worse than
  a visible gap.
- Do not close findings or accept risks from this skill; those are
  human-checkpointed governance actions.
