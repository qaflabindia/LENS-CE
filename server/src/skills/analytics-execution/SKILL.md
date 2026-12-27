---
name: analytics-execution
description: >
  This skill should be used when the user asks to "perform analytics",
  "build an analytical notebook", "run data analysis", "create a model pipeline",
  "perform machine learning analysis", "build train test validation splits",
  "validate model consistency over time", or "create an analytics workflow".
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [analytics, notebooks, machine-learning, validation]
    category: data-science
    related_skills: [synthetic-data-generation, analytical-storybook, model-serving-mlops]
---

# Analytics Execution

Run end-to-end analytical work from task brief to executed artifacts. Use this for domain-neutral analytics requests that require ELT, preprocessing, model training, validation, notebook generation, visualisation, and reproducible outputs.

## Procedure

1. Call `claim_task`.
2. Call `skills_list`; load `synthetic-data-generation`, `analytical-storybook`, or `model-serving-mlops` when the task includes those needs.
3. Call `discover_capabilities` with filter `coding` when scripts, notebooks, or dependency checks are needed.
4. Call `python_environment` with action `inspect` for required packages. For typical analytics notebooks, check `pandas`, `numpy`, `scikit-learn`, `matplotlib`, `seaborn`, `plotly`, `nbformat`, `jupyter`, and `mlflow`. If missing, call `python_environment` with action `install`.
5. Create an execution script with `code_write_file`; run it with `code_run_script`. The script must generate files rather than only printing code.
6. Build outputs in a reproducible folder layout under the tenant workspace:
   - `data/` for generated or transformed datasets
   - `notebooks/` for `.ipynb` story notebooks
   - `reports/` for markdown summaries
   - `models/` for serialized model artifacts
   - `mlruns/` or `serving/` for model tracking and serving assets
7. Submit the task only after artifacts are generated and a script execution log confirms completion.

## Analytics Requirements

- Separate raw, transformed, train, validation, and test data.
- Use at least three temporal or stratified splits when requested: train, validation, and test.
- Include batch validation for row counts, schema, missingness, duplicate keys, leakage checks, and target distribution drift.
- Prefer interpretable baseline models first. For sklearn white-box work, include logistic regression, linear or generalized linear models where appropriate, decision tree, naive Bayes, k-nearest neighbors, linear SVM, and calibrated variants when the task is classification.
- Capture metrics for each split and period: accuracy, precision, recall, F1, ROC-AUC, PR-AUC, calibration, confusion matrix, and business-specific loss metrics when applicable.
- Run period consistency checks across cohorts or time windows: score distribution drift, PSI, feature drift, calibration drift, approval or decision-rate stability, and error-rate movement.
- Include visual evidence across training, validation, and test stages: target distribution, missingness, feature distributions, correlation, model coefficients or feature importance, metric comparison, calibration, lift/decile charts, and period stability plots.

## Output Contract

Submit:
- generated artifact paths
- dependency status from `python_environment`
- executed script path and exit status
- notebook path
- dataset row count and split sizes
- validation summary
- model comparison summary
- productionization notes and residual risks
