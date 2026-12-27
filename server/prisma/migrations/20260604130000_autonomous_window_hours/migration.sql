-- Rename autonomous window columns to reflect hours as the unit of expression.
ALTER TABLE "tasks"
  RENAME COLUMN "autonomousWindowOffsetMins" TO "autonomousWindowOffsetHours";
ALTER TABLE "tasks"
  RENAME COLUMN "autonomousIntervalMins" TO "autonomousIntervalHours";
