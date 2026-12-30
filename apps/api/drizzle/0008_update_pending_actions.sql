ALTER TYPE pending_action_status
RENAME VALUE 'CONFIRMED' TO 'APPLIED';

ALTER TYPE pending_action_status

ADD VALUE 'NEEDS_CLARIFICATION' BEFORE 'PENDING';

ALTER TABLE pending_actions
ADD COLUMN candidates jsonb NOT NULL DEFAULT '[]'::jsonb,
ADD COLUMN clarification_question text,
ADD COLUMN result_entity_id uuid,
ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE pending_actions
ALTER COLUMN expires_at SET NOT NULL;

DROP INDEX IF EXISTS pending_actions_status_idx;
DROP INDEX IF EXISTS pending_actions_assistant_idx;

CREATE INDEX pending_actions_assistant_status_created_idx
ON pending_actions (assistant_id, status, created_at DESC);

CREATE INDEX pending_actions_expires_at_idx
ON pending_actions (expires_at);
