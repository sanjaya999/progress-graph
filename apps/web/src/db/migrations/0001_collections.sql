BEGIN;

CREATE TABLE collections (
  id text PRIMARY KEY DEFAULT gen_random_uuid()::text,
  user_id text NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  name text NOT NULL,
  description text,
  color text NOT NULL DEFAULT '#111111',
  start_date text,
  target_date text,
  created_at timestamptz NOT NULL DEFAULT now(),
  archived_at timestamptz,
  CONSTRAINT collections_id_user_id_unique UNIQUE (id, user_id),
  CONSTRAINT collections_valid_dates CHECK (target_date >= start_date)
);

CREATE INDEX collections_user_created_idx ON collections (user_id, created_at);

ALTER TABLE goals
  ADD COLUMN collection_id text,
  ADD CONSTRAINT goals_collection_owner_fk
    FOREIGN KEY (collection_id, user_id) REFERENCES collections (id, user_id)
    ON DELETE SET NULL (collection_id);

CREATE INDEX goals_user_collection_idx ON goals (user_id, collection_id);

COMMIT;
