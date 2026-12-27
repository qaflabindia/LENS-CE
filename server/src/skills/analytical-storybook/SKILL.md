---
name: analytical-storybook
description: >
  This skill should be used when the user asks to "create an analytical story",
  "build a storytelling notebook", "make an analysis storyboard", "add extensive visualisation",
  "explain model results visually", "create a data science narrative", or
  "turn analytics into an executive story".
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [storytelling, notebooks, visualisation, reporting]
    category: data-science
---

# Analytical Storybook

Turn analytical work into a coherent notebook or report that explains the business question, data journey, validation evidence, model development, and deployment readiness with visual proof.

## Procedure

1. Call `claim_task`.
2. Load any generated datasets or prior outputs with `code_list_directory` and `code_read_file`.
3. Call `python_environment` with action `inspect` for notebook and visualisation packages: `nbformat`, `pandas`, `matplotlib`, `seaborn`, `plotly`, and any modelling dependencies. Install missing packages when available.
4. Write and run a script that creates the notebook artifact. Prefer generating `.ipynb` with `nbformat` so markdown, code, outputs, and visual sections are structured consistently.
5. Include a markdown executive narrative and reproducible code cells. Avoid producing a notebook shell with empty or unexecuted analytical claims.
6. Save companion images or HTML charts when helpful, then reference their paths in the task submission.

## Story Structure

- Objective and audience
- Dataset generation or ingestion summary
- ELT and preprocessing choices
- Data quality and batch validation evidence
- Split strategy and leakage controls
- Exploratory visuals
- Model family comparison
- Training, validation, and test metrics
- Period consistency and drift checks
- Explainability and white-box interpretation
- Serving or MLOps readiness
- Limitations, monitoring plan, and next actions

## Visualisation Requirements

- Use charts that answer specific questions, not decorative plots.
- Show cohort or period views when time consistency matters.
- Include model-stage visuals across train, validation, and test splits.
- Include distribution, calibration, ranking, confusion, lift, and stability views for classification tasks.
- Use clear titles, labelled axes, readable legends, and consistent colors across repeated split or period comparisons.

## Output Contract

Submit:
- notebook path
- rendered chart paths when produced
- story outline
- validation evidence
- top findings
- caveats and production-readiness notes
