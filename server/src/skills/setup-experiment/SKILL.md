---
name: setup-experiment
description: >
  This skill should be used when the user asks to "set up an A/B test",
  "design a feature flag", "spec a feature experiment", "design an A/B experiment",
  "set up a feature toggle", "spec this as an experiment", "design the experiment for this feature",
  "produce an A/B test specification", "design a rollout experiment",
  "spec the feature flag for this rollout", "set up a controlled experiment for this feature",
  "design a canary release experiment", "produce an experiment plan for this feature",
  or "spec the A/B test for this change".
version: 1.0.0
domain: technical
policy: TECH_OPS_V1
governance: MAKER_CHECKER_GASTI
agents:
  doer:
    role: DOER
    capabilities:
      - claim_task
      - list_shared_files
      - read_shared_file
      - generate_report
      - log_event
      - hold_task
      - submit_task
  reviewer:
    role: REVIEWER
    capabilities:
      - approve_task
      - reject_task
      - request_rework
---

# Setup Experiment Skill

## Purpose

Designs and specifies feature flag and A/B experiment configurations — covering
hypothesis, variant definitions, assignment logic, metrics, sample size, duration,
guardrails, and rollout plan. Produces an experiment specification ready for
implementation in any feature flag or experimentation platform.

---

## Experiment Types

| Type | Description |
|------|------------|
| A/B test | Two variants (control + treatment); measure metric difference |
| Multivariate | 3+ variants; test multiple changes simultaneously |
| Feature flag | Boolean on/off; gradual rollout with no metric comparison |
| Canary release | Small % of traffic; watch for error rate before widening |
| Holdout | Keep % of users on old experience after full rollout |

---

## Processing Procedure (DOER)

### Step 1 — Claim and Read

Call `claim_task`. Call `list_shared_files`.

Read uploaded files: `read_shared_file` on each (feature specs, existing flag configs, product requirements, metrics docs).

If the feature and success metric are unclear:
```
hold_task({ reason: "Experiment unclear. Describe: what feature or change to test, what user behaviour you expect to change, and how you will measure success (primary metric)." })
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Experiment spec started",
  payload: { experimentType: "[type]", feature: "[feature name]" }})
```

### Step 2 — Produce Experiment Specification

```
# Experiment Specification — [Experiment Name]
**Type:** [A/B test / multivariate / feature flag / canary / holdout]
**Feature:** [what is being tested]
**Owner:** [team or role responsible]

---

## Hypothesis

**We believe** [change description]
**will result in** [expected effect on primary metric]
**for** [target user segment]
**because** [reasoning]

---

## Variants

| Variant | Key | Traffic % | Description |
|---------|-----|-----------|-------------|
| Control | `control` | [%] | Existing behaviour (no change) |
| Treatment | `treatment` | [%] | [what is different] |
| *(if multivariate)* | `variant_b` | [%] | [second treatment] |

**Assignment unit:** [user ID / session ID / device ID / account ID]
**Assignment method:** [deterministic hash / random per-session / sticky bucket]
**Stickiness:** [user sees same variant across sessions: Yes / No]

---

## Metrics

### Primary metric (the one experiment is powered to detect)
| Metric | Direction | Minimum detectable effect |
|--------|----------|--------------------------|
| [metric name] | ↑ increase / ↓ decrease | [N% or absolute delta] |

### Guardrail metrics (must not degrade)
| Metric | Threshold | Action if breached |
|--------|-----------|-------------------|
| Error rate | < [baseline + N%] | Pause experiment |
| Latency (p99) | < [baseline + Nms] | Pause experiment |
| [other guardrail] | [threshold] | [action] |

### Secondary metrics (observed but not decision-making)
| Metric | Why tracked |
|--------|------------|
| [metric] | [context] |

---

## Sample Size and Duration

**Required sample size:** [N users per variant — state method or "requires calculator"]
**Estimated duration:** [N days at current traffic]
**Minimum runtime:** [N days — to avoid novelty effect and cover weekly seasonality]

---

## Targeting

**Eligible users:** [all users / logged-in users / [segment] users / [geo]]
**Exclusions:** [internal users / beta users / [other exclusions]]
**Ramp schedule:**
| Day | Traffic % |
|-----|----------|
| 1 | [N%] |
| [N] | [N%] |
| Full ramp | 50/50 (or target %) |

---

## Flag Definition

```json
{
  "key": "[experiment-key]",
  "type": "[boolean / multivariate]",
  "defaultValue": false,
  "variants": ["control", "treatment"],
  "targeting": {
    "rules": [
      {
        "attribute": "[user.attribute]",
        "operator": "[in / not_in / equals]",
        "value": "[value]"
      }
    ],
    "percentageRollout": [N]
  }
}
```

---

## Decision Criteria

**Ship treatment if:**
- Primary metric improves by ≥ [minimum detectable effect]
- Statistical significance ≥ [95% / 99%]
- No guardrail metric breached

**Roll back if:**
- Any guardrail metric breached
- Primary metric degrades by ≥ [N%]

**Call it neutral if:**
- No significant effect detected after minimum runtime

---

## Rollout Plan

| Phase | Action | Owner |
|-------|--------|-------|
| Pre-launch | Flag off; implement tracking; verify metric collection | Engineering |
| Ramp | Enable at [N]%; watch guardrails for [N] days | [owner] |
| Full | Expand to [target %]; run for [N] days | [owner] |
| Decision | Analyse results; decide ship / rollback / extend | Product + Eng |
| Cleanup | Remove flag and dead code branch | Engineering |
```

Log:
```
log_event({ eventType: "PROGRESS", message: "Experiment spec complete",
  payload: { type: "[type]", variants: [N], metrics: [N], guardRails: [N] }})
```

### Step 3 — Generate Report

```
generate_report("[feature spec file]", "summary", "experiment spec — [experiment name]")
```

### Step 4 — Submit

Call `submit_task` with:
- `actualHours`: time spent
- `actualQty`: number of metrics defined (primary + guardrails + secondary)
- `narration`: experiment name, type, variant count, primary metric, guardrails, estimated duration
- `output`: complete experiment specification as markdown

## Review Procedure (REVIEWER)

Check:
1. Hypothesis is in structured form (believe / will result in / for / because)
2. Primary metric and guardrail metrics are distinct
3. Sample size and minimum duration are addressed
4. Flag definition includes targeting and rollout %
5. Decision criteria (ship / rollback / neutral) are explicit

On approval → `approve_task`. On rejection → `reject_task` with feedback.

## Constraints (TECH_OPS_V1)

- An experiment without a hypothesis and primary metric is not a valid experiment spec.
- Guardrail metrics are required — never spec an experiment that only tracks upside.
- `actualQty` = total metrics defined across all categories.

## Tool Signatures

```
claim_task() → { ok: boolean, taskId: string }
list_shared_files() → { files: [{ name, size, uploadedAt }] }
read_shared_file(filename: string) → { content: string }
generate_report(filename: string, reportType: 'summary' | 'cover_letter' | 'both', additionalNotes?: string) → { tableMarkdown?, letterMarkdown? }
log_event(eventType: string, message?: string, payload?: object) → { ok: boolean }
hold_task(reason: string) → { ok: boolean, newStatus: 'ON_HOLD' }
submit_task(actualHours: number, actualQty: number, narration: string, output?: string) → { ok: boolean, newStatus: 'PENDING_REVIEW' }
```
