---
name: mis-reporting
description: >
  This skill should be used when the user asks to create, refresh, automate,
  interpret, validate, or improve an MIS report, management report, operational
  report, performance report, status report, KPI pack, periodic business review,
  variance report, exception report, productivity report, executive summary,
  visualization, or interactive dashboard from any available business data,
  regardless of source system, file format, reporting technology, function, or
  industry.
version: 2.2.0
---

# MIS Reporting

Turn operational data into a validated, decision-ready management view. Apply the
same reporting discipline across functions, sources, technologies, and delivery
media. Adapt the metrics and artifact to the business decision.

Do not complete an MIS without a visual decision layer. Use an appropriate KPI
scorecard, chart, heatmap, control view, or dashboard rather than decoration.

## Fast path

1. Infer the audience, decision, reporting period, comparison basis, refresh mode,
   and required detail from the request and context.
2. Ask only when a missing answer would materially change the result. Otherwise
   proceed with a stated assumption.
3. Reuse approved metric definitions, templates, validation logic, and generation
   logic when available.
4. Run the five-stage reporting flow. Preserve evidence from every stage so each
   headline figure can be reproduced.

## Spreadsheet routing

When any source, template, or output is `.xlsx`, `.xlsm`, `.xls`, `.csv`, or
`.tsv`, call `skill_view` for `document-spreadsheet` before inspecting or changing
files and apply both skills. Treat `document-spreadsheet` as authoritative for
workbook integrity, merged cells, formulas, dynamic ranges, charts, recalculation,
template preservation, and spreadsheet validation. Do not proceed with generic
MIS generation alone when the deliverable is a spreadsheet.

## Logging and observability

Call `log_event` at the start and completion of every reporting-flow step. Use
`PROGRESS` for normal execution, `BLOCKED` for a failed gate, and `ERROR` for an
unexpected execution failure. Keep messages concise and place diagnostic facts in
`payload`.

Include these fields when applicable:

- `flowStep`, `status`, `sourcePaths`, `reportingPeriod`, and `recordCount`
- `inputCount`, `cleanCount`, `excludedCount`, `duplicateCount`, `nullCount`, and
  `anomalyCount`
- `metricCount`, `sliceDimensions`, `contributionBasis`, and `compositionDenominator`
- `outputPath`, `component`, `visualCount`, `chartTypes`, and `interactiveChecks`
- `checkName`, `expected`, `actual`, `difference`, `outcome`, and `evidencePath`
- policy evidence kind and the successful supporting tool-call identifier

Log the manifest capture after source discovery. Log every blocking validation
failure before holding or stopping work. At publication, log one component-level
validation result per page, sheet, panel, or exported view, followed by a final
summary containing total checks, passed checks, failed checks, warnings, final
artifact path, and limitations.

Never log credentials, access tokens, raw personal data, full source rows, or
unredacted tool output. Prefer counts, hashes, relative paths, check identifiers,
and bounded exception samples. Treat the Agent Event timeline as the operational
index and retain detailed validation output in a separate workspace artifact.

## Reporting flow

### Step 1 — Load and stage data

- **Suppliers:** ERP, CRM, databases, APIs, applications, files, manually supplied
  data, governed semantic layers, and prior reports
- **Inputs:** raw source data, reporting period, source definitions, prior report,
  and optional target artifact or template
- **Process:** inventory the sources and preserve them unchanged. Record source,
  refresh time, schema, grain, row count, units, and period coverage. Load through
  the most direct supported route. Discover the populated data boundary from the
  source structure; never assume a fixed row count or fixed cell range. Perform a
  lightweight check for readability, missing periods, empty sources, and obvious
  structural drift.
- **Outputs:** staged data, source manifest, load log, and initial anomaly list
- **Customers:** Step 2

### Step 2 — Validate and clean

- **Suppliers:** Step 1 and owners of governed business definitions
- **Inputs:** staged data, source manifest, metric contract, mappings, and any
  existing validation rules or validation artifact
- **Process:** validate schema, types, record counts, required values, uniqueness,
  nulls, ranges, statuses, dates, units, joins, and source totals. Detect duplicates,
  conflicting records, broken relationships, impossible date sequences, and
  out-of-period data. Quarantine or disclose anomalies; never silently delete or
  coerce them. Reuse the existing validator when reliable. For a repeatable or
  material workflow, create a parameterized validator when none exists and the
  runtime supports it. Derive data boundaries dynamically from tables, headers,
  schema, or populated regions. Emit structured checks and fail clearly when a
  blocking rule does not pass.
- **Outputs:** clean analysis-ready data, validation result, exception dataset, and
  reconciliation baseline
- **Customers:** Step 3

### Step 3 — Calculate, slice, and explain

- **Suppliers:** Step 2, approved KPI definitions, targets, budgets, forecasts, and
  comparable prior periods
- **Inputs:** clean data, metric contract, comparison basis, and business context
- **Process:** calculate only decision-relevant metrics. Slice by meaningful
  dimensions, compare like-for-like populations, analyze trends and aging, and
  identify material drivers. Perform contribution analysis by ranking the segments
  responsible for the total or change. Perform composition analysis with an
  explicit whole and denominator. Separate volume, rate, and mix effects when the
  data supports decomposition. Never sum rates or percentages across groups.
  Distinguish observed facts from causal hypotheses.
- **Outputs:** KPI scorecard, chart-ready aggregates, trends, contribution and
  composition views, exception priorities, and supported narrative findings
- **Customers:** Step 4

### Step 4 — Compose and visualize

- **Suppliers:** Step 3, report owner, approved design system, and existing template
- **Inputs:** reconciled metrics, chart-ready aggregates, findings, audience needs,
  delivery medium, and template or layout constraints
- **Process:** arrange the story from overview to trend, drivers, composition,
  exceptions, detail, and action. Select each visual for a specific question. Build
  or update every required page, sheet, panel, or view. Bind visuals and fill
  regions to dynamic data boundaries so growth or shrinkage does not leave missing
  records, stale series, or ghost rows. Reuse the existing generator when reliable.
  For a repeatable or material workflow, create a parameterized generator when
  none exists and the runtime supports it. Preserve governed terminology, formats,
  formulas, filters, and branding.
- **Outputs:** composed MIS artifact, visualization layer, interaction design when
  useful, and generation log
- **Customers:** Step 5

### Step 5 — Validate and publish

- **Suppliers:** Step 4 and the staged, clean, and analysis datasets from prior steps
- **Inputs:** composed artifact, reconciliation baseline, generator log, and an
  independent validator or review method
- **Process:** independently reconcile displayed totals, counts, rates, trends,
  segments, tables, and chart series to the clean source. Check every page, sheet,
  panel, filter state, and drill path. Verify titles, periods, units, legends,
  ordering, conditional colors, empty states, clipping, readability, and stale
  content. Exercise interactive defaults, filter combinations, resets, and exports.
  For repeatable or material output, create a parameterized artifact validator when
  none exists and the runtime supports it. Record pass or fail by report component;
  do not publish on a blocking failure.
- **Outputs:** validated final MIS, component-level validation log, disclosed
  limitations, refresh artifacts, and action-ready summary
- **Customers:** business owners, leadership, operators, reviewers, and downstream
  reporting processes

## Define the metric contract

Determine before calculation:

- **Audience and decision:** who acts and what decision the report enables
- **Period:** start, end, timezone, business calendar, cutoff, and refresh timestamp
- **Grain:** what one record or event represents
- **Dimensions:** relevant slices such as business unit, cluster, persona, owner,
  customer, product, geography, priority, channel, or process stage
- **Measures:** counts, amounts, durations, capacity, quality, risk, or value
- **State model:** valid statuses and treatment of reopened, cancelled, rejected,
  duplicated, transferred, and late-arriving records
- **Benchmarks:** prior period, plan, budget, target, SLA, forecast, or peer group

Never silently mix grains, populations, date meanings, currencies, or units.

For flow-based operations, consider:

```text
closing = opening + inflow - outflow +/- adjustments
rate = eligible successes / eligible population
variance = actual - comparison
variance % = (actual - comparison) / comparison
productivity = accepted output / agreed capacity or effort unit
composition share = segment value / total eligible value
contribution to change = segment change / total change
```

Label undefined percentages instead of dividing by zero. Distinguish `0`, blank,
not applicable, and unavailable. Prefer median, percentiles, or aging bands when an
average would conceal the distribution.

## Choose the visual form

Match the visual to the management question:

- **Current condition:** KPI scorecard with actual, target, variance, and status
- **Change over time:** line or area chart with a consistent time grain
- **Category comparison:** sorted bar, column, or dot plot
- **Contribution to movement:** waterfall, ranked variance bar, or driver table
- **Composition:** stacked bar, 100% stacked bar, or treemap with an explicit total
- **Distribution and risk:** histogram, box plot, percentile band, or aging heatmap
- **Process flow:** funnel, stage-flow view, or control chart when the process fits
- **Relationship:** scatter plot with meaningful encodings and sufficient records
- **Exact detail:** conditional table with drill-through identifiers
- **Geography:** map only when location is analytically relevant

Use a truthful scale and consistent units. Keep colors semantic and accessible.
Make every title state the finding or question, and show period and filter context.
Avoid decorative charts, crowded legends, 3D effects, and unjustified dual axes.

## Decide on interactivity

Add interactivity only when it helps the audience answer a recurring follow-up
question such as “which segment?”, “which period?”, “what changed?”, or “which
records?”. Prefer a static, auditable view for fixed distribution or sign-off.

When interaction is useful, define:

- default state, global and local filter scope, and visible active-filter context
- drill-down and drill-through hierarchy
- cross-filter behavior, reset behavior, tooltips, and export expectations
- empty, loading, stale, unauthorized, and no-result states
- reconciliation rules that continue to hold under every supported filter state

Do not use interaction to hide missing definitions or an overloaded composition.

## Default composition

Unless an approved template exists, compose the MIS in this order:

1. executive snapshot and reporting context
2. KPI scorecard with target or comparison
3. trend and contribution analysis
4. composition and segment analysis
5. exceptions, aging, and risk
6. detail or drill-through records
7. actions, owners, and expected effects
8. source, refresh, definitions, exclusions, assumptions, and limitations

## Completion standard

Complete only when:

- scope, population, period, grain, and refresh time are unambiguous
- every headline KPI has a defined and reproducible calculation
- staged, clean, analytical, and displayed totals reconcile
- comparisons use like-for-like populations
- every visual has a management purpose and correct source binding
- contribution and composition denominators are explicit
- dynamic data boundaries handle growth and shrinkage safely
- material exceptions remain visible rather than buried in averages
- static and interactive states pass the required validation
- insights distinguish facts from hypotheses
- actions connect directly to reported evidence

Favor a correct, compact first MIS over speculative analysis or unnecessary visual
complexity. Expand only when the decision, risk, or audience warrants it.
