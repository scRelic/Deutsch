CREATE TABLE sync_records (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  kind text NOT NULL CHECK (kind IN ('word', 'review', 'schedule', 'training', 'limit', 'pack', 'activity')),
  entity_id text NOT NULL,
  payload jsonb NOT NULL,
  version bigint GENERATED ALWAYS AS IDENTITY,
  operation_id uuid NOT NULL,
  PRIMARY KEY (user_id, kind, entity_id)
);
CREATE INDEX sync_records_cursor_idx ON sync_records (user_id, version);

CREATE TABLE sync_receipts (
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  operation_id uuid NOT NULL,
  operation jsonb NOT NULL,
  receipt jsonb NOT NULL,
  PRIMARY KEY (user_id, operation_id)
);

-- Copy private words already created through the original CRUD API, preserving their UUIDs.
DO $$
DECLARE owner_id text;
BEGIN
  FOR owner_id IN SELECT id FROM "user" LOOP
    PERFORM set_config('deutsch.user_id', owner_id, true);
    INSERT INTO sync_records (user_id, kind, entity_id, payload, operation_id)
    SELECT user_id, 'word', id::text,
      grammar || jsonb_strip_nulls(jsonb_build_object(
        'german', german, 'ukrainian', ukrainian, 'level', level, 'category', category,
        'topic', topic, 'example', example, 'exampleTranslation', example_translation,
        'createdAt', to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')
      )), gen_random_uuid()
    FROM user_words WHERE user_id = owner_id;
  END LOOP;
  PERFORM set_config('deutsch.user_id', '', true);
END $$;

DO $$
DECLARE table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['sync_records', 'sync_receipts'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY user_isolation ON %I USING (user_id = nullif(current_setting(''deutsch.user_id'', true), '''')) WITH CHECK (user_id = nullif(current_setting(''deutsch.user_id'', true), ''''))',
      table_name
    );
  END LOOP;
END $$;
