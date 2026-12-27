---
name: grc-internal-audit
description: >
  This skill should be used when the user asks to "run an independent audit
  test", "test a control's design", "test operating effectiveness",
  "perform an internal audit review", "assess control assurance", "which
  controls are due for independent testing", or "act as internal audit
  for this control".
version: 1.0.0
domain: governance
metadata:
  lens:
    category: system
    tags: [grc, compliance, internal-audit, control-testing]
---

# GRC Internal Audit

Perform independent testing of a control's design (TOD) and operating
effectiveness (TOE), distinct from the control owner's self-attestation.
Independence is the point: this skill's persona must never be the control's
owner, and every result is recorded and anchored, never estimated or assumed.

## Workflow

1. Call `grc_query_posture` with `view: "controls"` to find the control under
   review and confirm its `ownerId` is not the acting persona.
2. Call `grc_query_posture` with `view: "evidence"` to read the evidence
   supporting the control — this is the primary basis for a test of
   operating effectiveness (does the evidence actually demonstrate the
   control operated as described, for the period under test?).
3. For a **test of design (TOD)**: assess whether the control, as described,
   would actually address the risk it exists to mitigate — a control can be
   consistently followed and still be badly designed.
4. For a **test of operating effectiveness (TOE)**: sample the evidence
   against the stated period; note the sample basis (how many items, what
   selection method) in `samplingNote`.
5. Call `grc_record_control_test` with `controlId`, `testType`, `result`,
   `periodStart`, `periodEnd`, a `rationale` that states what was observed
   (not just the conclusion), and `samplingNote` when a TOE sampled evidence.
   This call always requires human checkpoint approval before it commits —
   present the finding and wait.
6. When the result is `INEFFECTIVE`, say so plainly in the task summary: the
   control will fail immediately and this cascades into framework coverage
   and every linked risk's residual score. Do not soften an ineffective
   result to avoid the cascade — an inaccurate PASS is worse than the
   disruption of an accurate FAIL.

## Rules

- Never test a control the acting persona owns — `grc_record_control_test`
  rejects this server-side, but check first rather than relying on the
  rejection.
- Rationale must describe what was actually observed, not restate the
  result ("sampled 25 of 140 access changes for Q2, all had documented
  manager approval" — not "control is effective").
- A test of design failing does not require a corresponding test of
  operating effectiveness to also fail, or vice versa — record each
  independently; do not infer one from the other.
- This skill records evidence of independent assurance. It does not close
  findings, accept risks, or confirm mappings — those remain separate,
  human-governed actions.
