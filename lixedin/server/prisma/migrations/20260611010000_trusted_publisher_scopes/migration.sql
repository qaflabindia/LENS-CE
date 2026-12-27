-- Add trustedScopes to TrustedPublisher
-- Empty array (default) = publisher is trusted for all event types.
-- Non-empty = allowlist of PublicationEventType values the publisher may submit.

ALTER TABLE "trusted_publishers"
  ADD COLUMN "trustedScopes" TEXT[] NOT NULL DEFAULT '{}';
