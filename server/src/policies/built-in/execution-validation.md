---
id: execution-validation
name: Execution and validation
description: Controls source protection, validation gates, separate outputs, and management-facing evidence.
version: 1
managementState: MANAGED_HERE
controlPlane: Policy Hub profiles
enforcementPoints: ["Agent system prompt", "File and script capabilities", "Step completion", "Mission submission"]
---
# Execution and validation

Resolved profile: **{{profileName}} v{{profileVersion}} ({{profileSource}})**
Protected input types: **{{protectedExtensions}}**

## Rules

- Discover and preserve protected inputs before mutation.
- Treat files captured in the protected-input manifest as immutable.
- Write generated work to a separate output path.
- Require configured validation and evidence gates before completion.
- Block completion when integrity or evidence checks fail.

## Agent instructions

- Call `list_shared_files` before any workspace write or script execution.
- Never use a protected input path as an output path.
- Expect LENS to restore a protected input and block the call if a script changes or deletes it.
- Record required acceptance evidence with `record_policy_evidence` before submission.
- Template round-trip evidence required: **{{requireRoundTripCheck}}**.
- Zero-exit validator evidence required: **{{requireValidatorExitCodeZero}}**.
- Separate validated output required: **{{requireSeparateValidatedOutput}}**.
- Visual evidence required: **{{requireVisualEvidence}}**.
- Print `LENS_POLICY_EVIDENCE:TEMPLATE_ROUND_TRIP:PASS` only after structural comparison passes.
- A validator must exit non-zero when any assertion fails. On success, emit exactly one structured line:
  `LENS_VALIDATION_RESULT={"status":"PASS","checks":[{"name":"check name","passed":true}],"artifactPaths":["relative/output"]}`.
- Include every required assertion in `checks`. The runtime rejects empty checks, failed or missing checks, truncated output, and missing referenced artifacts.

Platform source immutability, overwrite denial, restoration, and completion-time hash verification cannot be weakened by this document or by a prompt.
