CREATE TYPE review_rating AS ENUM ('again', 'hard', 'good', 'easy');

CREATE TABLE word_progress (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  dictionary_word_id text REFERENCES dictionary_words(id),
  user_word_id uuid,
  stage smallint NOT NULL DEFAULT -1 CHECK (stage BETWEEN -1 AND 6),
  next_at timestamptz,
  last_at timestamptz,
  errors integer NOT NULL DEFAULT 0 CHECK (errors >= 0),
  successes integer NOT NULL DEFAULT 0 CHECK (successes >= 0),
  CHECK (num_nonnulls(dictionary_word_id, user_word_id) = 1),
  UNIQUE (user_id, dictionary_word_id),
  UNIQUE (user_id, user_word_id),
  FOREIGN KEY (user_id, user_word_id) REFERENCES user_words(user_id, id) ON DELETE CASCADE
);
CREATE INDEX word_progress_due_idx ON word_progress (user_id, next_at);

CREATE TABLE review_history (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  dictionary_word_id text REFERENCES dictionary_words(id),
  user_word_id uuid,
  rating review_rating NOT NULL,
  reviewed_at timestamptz NOT NULL DEFAULT now(),
  stage_after smallint NOT NULL CHECK (stage_after BETWEEN -1 AND 6),
  next_at timestamptz NOT NULL,
  CHECK (num_nonnulls(dictionary_word_id, user_word_id) = 1),
  FOREIGN KEY (user_id, user_word_id) REFERENCES user_words(user_id, id) ON DELETE CASCADE
);
CREATE INDEX review_history_user_idx ON review_history (user_id, reviewed_at DESC);
CREATE INDEX review_history_user_word_idx ON review_history (user_id, user_word_id);

CREATE TABLE training_sessions (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  mode text NOT NULL CHECK (mode IN ('de-ua', 'ua-de', 'writing', 'articles', 'grammar', 'listening', 'mixed')),
  settings jsonb NOT NULL DEFAULT '{}',
  questions jsonb NOT NULL DEFAULT '[]',
  answers jsonb NOT NULL DEFAULT '[]',
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  CHECK (finished_at IS NULL OR finished_at >= started_at),
  CHECK (jsonb_typeof(settings) = 'object' AND jsonb_typeof(questions) = 'array' AND jsonb_typeof(answers) = 'array')
);
CREATE INDEX training_sessions_user_idx ON training_sessions (user_id, started_at DESC);

CREATE TABLE user_settings (
  user_id text PRIMARY KEY REFERENCES "user"(id) ON DELETE CASCADE,
  new_word_limit smallint NOT NULL DEFAULT 5 CHECK (new_word_limit BETWEEN 0 AND 100),
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  updated_at timestamptz NOT NULL DEFAULT now()
);

DO $$
DECLARE
  table_name text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY['user_words', 'word_progress', 'review_history', 'training_sessions', 'user_settings'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', table_name);
    EXECUTE format(
      'CREATE POLICY user_isolation ON %I USING (user_id = nullif(current_setting(''deutsch.user_id'', true), '''')) WITH CHECK (user_id = nullif(current_setting(''deutsch.user_id'', true), ''''))',
      table_name
    );
  END LOOP;
END $$;
