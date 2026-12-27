---
name: model-serving-mlops
description: >
  This skill should be used when the user asks to "serve a model",
  "package a model for deployment", "deploy from a notebook", "add MLflow",
  "create model serving", "build an MLOps workflow", "track model experiments",
  or "prepare a trained model for production".
version: 1.0.0
metadata:
  lens:
    role: DOER
    tags: [mlops, model-serving, mlflow, deployment, monitoring]
    category: data-science
---

# Model Serving and MLOps

Package analytical models for reproducible serving and operational review. Use a generic serving path; do not hard-code domain-specific deployment logic into the skill.

## Procedure

1. Call `claim_task`.
2. Inspect generated model artifacts, notebooks, and data contracts.
3. Call `python_environment` with action `inspect` for `scikit-learn`, `joblib`, `mlflow`, `fastapi`, `uvicorn`, and any requested serving framework. Install missing packages when available.
4. Write a packaging script that saves:
   - trained model artifact
   - preprocessing pipeline
   - feature schema
   - sample request payload
   - batch scoring script
   - serving entrypoint
   - monitoring checklist
5. Use MLflow when requested or available: log parameters, metrics, artifacts, signature, input example, and model version notes. If MLflow is unavailable, create a local model registry folder with equivalent metadata.
6. Run a smoke test with sample records. Validate prediction shape, required features, missing-field errors, and deterministic output for a fixed model version.

## Production Readiness Checks

- Confirm train/validation/test metrics and period consistency before packaging.
- Save feature order and preprocessing with the model, not separately in prose.
- Include batch validation before scoring: schema, nulls, ranges, categories, and row counts.
- Include monitoring hooks for data drift, prediction drift, calibration drift, performance decay, and error rates.
- Include rollback notes and model version identifiers.
- Never claim live production deployment unless the task provides an actual production target and the deployment command succeeds.

## Output Contract

Submit:
- model artifact path
- preprocessing artifact path
- MLflow run or local registry path
- serving entrypoint path
- batch scoring script path
- sample request path
- smoke-test result
- production readiness checklist
