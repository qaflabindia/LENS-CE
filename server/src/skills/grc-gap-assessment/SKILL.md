---
name: grc-gap-assessment
description: >
  This skill should be used when the user asks to "run a gap assessment",
  "assess framework coverage", "find compliance gaps", "summarize audit
  readiness", "which requirements are uncovered", "draft a gap narrative",
  or "report on our compliance posture".
version: 1.0.0
domain: governance
metadata:
  lens:
    category: system
    tags: [grc, compliance, gap-assessment]
---

# GRC Gap Assessment

Produce a grounded gap assessment for an activated compliance framework:
which requirements are covered, partially covered, or open, why, and what
closes each gap. Read live posture data — never estimate coverage from memory.

## Workflow

1. Call `grc_query_posture` with `view: "frameworks"` and select the target
   framework version id.
2. Call `grc_query_posture` with `view: "coverage"` and the
   `frameworkVersionId`. Record `total`, `covered`, `partiallyCovered`,
   `gaps`, and the `gapRequirements` list.
3. Call `grc_query_posture` with `view: "controls"` and `view: "evidence"` to
   explain each gap: a requirement is open either because no control maps to
   it, the mapping is unconfirmed, or the mapped control is not operating
   (missing, expired, or failing evidence).
4. Call `grc_query_posture` with `view: "findings"` — open findings on mapped
   controls explain degraded coverage and belong in the narrative.
5. Draft the assessment with, per gap: the requirement ref and title, the
   root cause category (no control / unconfirmed mapping / control not
   operating / open finding), and the concrete next action (create control,
   confirm mapping, collect evidence, remediate finding).
6. Use `generate_report` to produce the deliverable, then `submit_task` with
   the headline numbers in the summary.

## Rules

- Report the discrete counts exactly as returned — never invent a percentage
  that cannot be reconciled against the requirement list.
- Distinguish "partially covered" (confirmed partial-strength mapping) from
  "covered" — do not merge the two.
- Recommendations must name the specific control or requirement, not generic
  advice.
- Confirming mappings, closing findings, and accepting risks are human
  actions; propose them, do not perform them.
