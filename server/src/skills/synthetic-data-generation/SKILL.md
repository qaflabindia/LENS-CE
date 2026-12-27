---
name: synthetic-data-generation
description: >
  This skill should be used when the user asks to "create synthetic data",
  "generate a sample dataset", "make a realistic dataset", "simulate records",
  "generate 100000 records", "create synthetic tabular data", or
  "produce data for analytics testing".
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [data-generation, synthetic-data, simulation, validation]
    category: data-science
---

# Synthetic Data Generation

Create domain-aware synthetic tabular datasets without encoding a single domain into the skill. Generate realistic records, labels, time periods, and imperfections that support downstream analytics, modelling, validation, and storytelling.

## Procedure

1. Call `claim_task`.
2. Identify the grain, row count, entity keys, time period, target labels, and downstream use cases.
3. Call `python_environment` with action `inspect` for `pandas`, `numpy`, and any requested output libraries. Install missing packages with `python_environment` when available.
4. Write a generator script with `code_write_file`; execute it with `code_run_script`.
5. Save the generated dataset and a data dictionary. Use CSV or Parquet when available; fall back to CSV when Parquet dependencies are missing.
6. Generate a validation report that proves the row count, schema, key uniqueness, missingness profile, label distribution, time coverage, and feature ranges.

## Dataset Design Rules

- Use deterministic seeds and record them in the output.
- Include natural keys and surrogate keys where useful.
- Include continuous, categorical, date, ordinal, and binary fields when the analysis needs them.
- Build causal structure before labels: macro or time factors, entity attributes, exposure or behavior variables, then labels or outcomes.
- Add controlled imperfections: missing values, outliers, delayed fields, segment-specific distributions, and non-random missingness.
- Avoid perfect separability. Labels must include noise and overlap between positive and negative classes.
- For time-aware modelling, create period columns and ensure train, validation, and test periods can be separated without leakage.
- For regulated or risk analytics, include model governance fields: generation version, scenario id, observation date, label horizon, and data-quality flags.

## Output Contract

Submit:
- dataset path
- data dictionary path
- row count and column count
- generation seed
- split-ready period fields
- label distribution
- validation checks and warnings
- limitations of synthetic realism
