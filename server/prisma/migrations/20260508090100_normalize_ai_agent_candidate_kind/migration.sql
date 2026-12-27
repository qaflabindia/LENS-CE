UPDATE "task_execution_delegations"
SET "candidateKind" = 'AI_AGENT'
WHERE "candidateKind" IN ('OPENCLAW', 'SUPERAGI', 'ANTHROPIC_SDK');

UPDATE "task_sequence_steps"
SET "candidateKind" = 'AI_AGENT'
WHERE "candidateKind" IN ('OPENCLAW', 'SUPERAGI', 'ANTHROPIC_SDK');

UPDATE "task_run_step_executions"
SET "selectedCandidateKind" = 'AI_AGENT'
WHERE "selectedCandidateKind" IN ('OPENCLAW', 'SUPERAGI', 'ANTHROPIC_SDK');
