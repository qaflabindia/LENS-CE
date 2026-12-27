---
name: document-spreadsheet
description: >
  This skill should be used when a task requires inspecting, creating, modifying,
  validating, reconciling, or reporting from spreadsheets, including Excel or CSV
  sources, MIS reports, formulas, dynamic ranges, charts, dashboards, or
  template-preserving workbook updates.
version: 2.0.0
---

# Spreadsheet Intelligence and MIS Reporting

## Purpose

Inspect, interpret, transform, calculate, validate, and present spreadsheet-based
business data as reliable management information while preserving workbook
structure, formulas, formatting, traceability, and reporting controls.

Apply this skill to `.xlsx`, `.xlsm`, `.xls`, `.csv`, and `.tsv` inputs. Treat a
workbook as a governed business artifact, not merely a table of values.

## Non-negotiable operating contract

1. Preserve every workspace-relative path returned by `list_shared_files`
   unchanged throughout the run.
2. Keep source data and templates immutable. Load the template and save a new
   sibling output in the same discovered folder; never use an input path as a
   write target.
3. Inspect the technology stack before authoring or running a script. Never infer
   that Python, a package, a recalculation engine, or a rendering engine exists.
4. Preserve workbook semantics, not only cell values. Inspect formulas, styles,
   merges, validations, names, tables, drawings, charts, links, visibility, and
   date/number types before modification.
5. Use dynamic data boundaries derived from headers, tables, populated cells, or
   named ranges. Never hard-code row counts, category counts, or a fixed reporting
   period unless the business requirement explicitly fixes them.
6. Separate generation from validation. Run an independent validator against the
   saved output and the original sources.
7. Do not complete a task with an unverified formula cache, broken chart range,
   missing sheet, failed reconciliation, or unavailable required visual check.
8. Expose the original failure category, root cause, affected path or sheet, and
   recovery action. Do not reduce a concrete exception to “processing failed.”

## Capability route

Use only capabilities confirmed for the active role and runtime:

1. Call `claim_task` when task ownership is required.
2. Call `list_shared_files` once with sufficient depth. Record the exact paths of
   every source, template, script, and required output.
3. Call `discover_capabilities` for the `coding` toolset with availability checks
   enabled. Confirm `python_environment`, `code_write_file`, `code_run_script`,
   and `code_read_file` before relying on them.
4. Call `python_environment` with action `inspect` for the packages required by
   the selected workbook strategy. Install missing packages through
   `python_environment`; never run package installation inside an authored script.
5. Use `code_write_file` for focused, reusable inspection, generation, and
   validation scripts. Pass exact discovered paths as `code_run_script` arguments.
6. Use `log_event` for the input manifest, inspection result, transformations,
   reconciliations, exceptions, and output manifest.
7. Use `record_policy_evidence` to bind successful round-trip, validator, separate
   output, and visual-evidence results to the effective runtime policy.
8. Use `complete_step` only after that workflow step's acceptance checks pass.
   Use `submit_task` only after every step and final validation pass.
9. Use `hold_task` when a required workbook engine, dependency, source,
   recalculation facility, rendering facility, or business rule is unavailable.

Do not use `validate_file` or `generate_report` for Excel workbook integrity;
those capabilities do not perform formula-, format-, chart-, or template-aware
validation. Do not decode a binary workbook as text.

## Phase 1 — Discover and inventory

Create a source manifest before transformation. Capture relative path, extension,
byte size, cryptographic hash, modification timestamp, and declared role such as
source, template, mapping, or prior output. Reject ambiguous file selection rather
than choosing by filename similarity.

Inspect the workbook without saving it. Record:

- sheet order, visibility, used dimensions, and populated regions;
- candidate headers, tables, filters, totals rows, and relationships among sheets;
- named ranges, formulas, external links, calculation settings, and formula errors;
- merged cells, conditional formats, data validations, row/column dimensions,
  frozen panes, print areas, and protection;
- cell value types, number/date formats, blank-versus-empty-formula distinctions,
  and representative records;
- pivot definitions, drawings, images, charts, chart series, and source ranges;
- workbook type, macros, and features the chosen library cannot safely preserve.

For `.xlsm`, use a macro-preserving load/save mode and verify that the VBA project
survives. For legacy `.xls`, select a compatible reader and writer explicitly;
never silently convert or overwrite it. If faithful preservation is unavailable,
hold the task or produce an approved new-format derivative while retaining the
original.

## Phase 2 — Model the MIS requirement

Translate the request and template into a written model before population:

- define the fact-table grain and unique key;
- identify dimensions, hierarchies, dates, business units, products, channels,
  branches, customers, and responsible owners;
- define KPI names, source fields, filters, aggregation rules, units, signs,
  precision, targets, actuals, variance formulas, trends, and exception thresholds;
- map each source field and KPI to its destination sheet, table, range, formula,
  card, pivot, or chart;
- record assumptions and unresolved business rules.

Resolve conflicting definitions using source authority, effective date, and task
instructions. Log the conflict and selected rule. Never average or merge conflicting
facts without an explicit reconciliation rule.

## Phase 3 — Validate and transform source data

Validate schema and headers, row counts, required fields, keys, nulls, duplicates,
types, dates, numeric signs, allowed values, referential integrity, outliers, and
source control totals. Distinguish fatal errors from warnings.

Clean, normalize, join, filter, map, aggregate, pivot, and reconcile data in a
staged representation. Preserve raw values and lineage. Avoid lossy type coercion:
retain identifiers with leading zeroes, use proper date cells, and keep monetary
precision consistent with the business rule.

Produce a staged-data artifact and an anomaly log when the workflow requires them.
Stop before report generation when a fatal source anomaly remains unresolved.

## Phase 4 — Generate or modify the workbook

Load the template once and save only to the planned output path. Populate existing
regions using the template's structure and styles. Expand or shrink rows vertically
from discovered boundaries; update tables, autofilters, validations, formulas,
conditional formatting, merged regions, print areas, named ranges, and chart source
ranges to match the final extent.

Preserve workbook and worksheet order, hidden sheets, panes, widths, heights,
number formats, fonts, fills, borders, alignment, formulas, defined names, links,
and macros unless the specification explicitly changes them. Copy styles from the
correct template row or region, not from an arbitrary neighbouring cell.

Generate and audit formulas as formulas. Support relative and absolute references,
`SUMIFS`, lookup patterns, financial formulas, and dynamic-array formulas only when
the target spreadsheet engine supports them. Check for hard-coded values in
formula regions, broken references, inconsistent formula families, circular
references, and unsupported functions.

Use workbook tables or derived dynamic boundaries for growing data. Never embed a
previous run's row count or category labels in the script. Rebuild a chart only
when preservation is unsafe; otherwise update every series formula, category range,
title, legend, axis, and placement intentionally.

### Merged-cell contract

Inventory and map every merged range on management-facing sheets before writing.
Treat each merged range as one explicit destination and populate it individually
through its top-left anchor cell. In spreadsheet libraries where non-anchor cells
are read-only or discard writes, never write a value to those cells and never
interpret a discarded non-anchor write as success.

Before inserting or deleting rows or columns that intersect a merged range,
capture the range, anchor value or formula, style, borders, alignment, and related
object references. Modify only the new output workbook, then recreate and verify
the intended merge after resizing. Do not delete rows through existing merges or
charts and assume the library will repair them.

If the business requirement says every underlying cell must hold an independent
value, explicitly unmerge that output range, preserve the visual style on each
resulting cell, populate each cell separately, and validate the changed layout.
Do not silently unmerge a template or replace a merged KPI card with ordinary
cells. Treat missing anchor values, unexpected merge-map changes, overlapping
merges, or writes discarded by merged-cell semantics as fatal generation errors.

## Phase 5 — Recalculate, validate, and reconcile

Open or recalculate the generated workbook with a compatible spreadsheet engine
when formulas drive reported values. Reload the recalculated file before checking
cached results. If no compatible recalculation engine is available, report the
formula-validation limitation and hold any task that requires verified formula
outputs.

Run an independent validation script that reads the original sources and final
output. At minimum, validate:

- output existence, file type, openability, sheet names, sheet order, and dimensions;
- source-to-stage and source-to-report row counts, distinct keys, sums, and KPI totals;
- sheet-by-sheet and dashboard-to-detail reconciliation at the required grain;
- nulls, duplicates, types, dates, formulas, formula errors, names, tables, merged
  regions, validations, hidden state, formatting anchors, macros, and external links;
- every expected merged range, its top-left anchor value or formula, the absence
  of unintended values in non-anchor cells, and any explicitly approved unmerge;
- chart count, chart titles, series counts, and every series/category reference
  against a populated valid range;
- required labels, KPI cards, totals, periods, units, and exception indicators;
- source and template hash stability.

Write a machine-readable validation log plus a human-readable summary. Include a
pass/fail result for every sheet and check. Make the validator exit non-zero when
any required check fails; never print completion or advance the workflow after a
failed assertion. After all required checks pass, emit exactly one structured
`LENS_VALIDATION_RESULT={"status":"PASS","checks":[{"name":"check name","passed":true}],"artifactPaths":["relative/output"]}`
line with every assertion and produced artifact represented. Print
`LENS_POLICY_EVIDENCE:TEMPLATE_ROUND_TRIP:PASS`
only after the disposable template round-trip comparison passes.

## Phase 6 — Visual and business review

Render every management-facing sheet through an available compatible facility.
Inspect for clipped text, blank cards, misplaced objects, stale chart ranges,
overlapping labels, wrong units, broken number formats, hidden output, and layout
drift. Attach available images with `submit_visual_evidence`. If rendering is a
required acceptance condition and no facility is available, use `hold_task`.

Explain material changes, causes supported by the data, exceptions, and KPIs that
need intervention. Separate observed facts from assumptions and hypotheses. Never
invent causation from correlation.

## Audit and output contract

Produce or reference:

- immutable source and template manifest with hashes;
- staged/clean data and anomaly report when applicable;
- generation and validation scripts with relative input/output arguments;
- completed workbook under a new output filename;
- sheet-by-sheet validation log and reconciliation summary;
- visual evidence or an explicit rendering blocker;
- assumptions, limitations, timestamps, package/runtime versions, and exception
  history.

Submit only when all required checks pass, outputs exist at recorded relative paths,
inputs remain hash-identical, and the narration identifies every artifact. A
reviewer must independently inspect the validation evidence before calling
`approve_task`; otherwise call `request_rework` or `reject_task` with the exact
failed check and required correction.
