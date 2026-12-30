CREATE TYPE assistant_context_role AS ENUM ('USER', 'ASSISTANT');

ALTER TABLE assistant_context
ADD COLUMN role assistant_context_role NOT NULL DEFAULT 'USER',
ADD COLUMN pending_action_id uuid,
ADD COLUMN metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE assistant_context
ADD CONSTRAINT assistant_context_pending_action_id_pending_actions_id_fk
FOREIGN KEY (pending_action_id)
REFERENCES pending_actions(id)
ON DELETE SET NULL;

CREATE INDEX assistant_context_pending_action_id_idx
ON assistant_context (pending_action_id);
