UPDATE "task_sequence_steps"
SET "status" = 'PENDING'
WHERE "status" <> 'PENDING';
