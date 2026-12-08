CREATE TYPE word_level AS ENUM ('A1', 'A2', 'B1', 'B2', 'C1', 'C2');
CREATE TYPE word_category AS ENUM (
  'verb', 'noun', 'adjective', 'adverb', 'pronoun', 'preposition', 'conjunction', 'numeral', 'phrase'
);
CREATE TYPE word_topic AS ENUM ('everyday', 'food', 'animals', 'education', 'travel', 'home', 'services', 'work');

CREATE TABLE dictionary_words (
  id text PRIMARY KEY,
  german text NOT NULL,
  ukrainian text NOT NULL,
  level word_level NOT NULL,
  category word_category NOT NULL,
  topic word_topic,
  example text NOT NULL DEFAULT '',
  example_translation text NOT NULL DEFAULT '',
  grammar jsonb NOT NULL DEFAULT '{}',
  source_url text,
  source_license text,
  CHECK (jsonb_typeof(grammar) = 'object')
);
CREATE INDEX dictionary_words_filter_idx ON dictionary_words (level, category, topic);

CREATE TABLE user_words (
  id uuid PRIMARY KEY,
  user_id text NOT NULL REFERENCES "user"(id) ON DELETE CASCADE,
  lexical_key text NOT NULL,
  german text NOT NULL,
  ukrainian text NOT NULL,
  level word_level NOT NULL,
  category word_category NOT NULL,
  topic word_topic,
  example text NOT NULL DEFAULT '',
  example_translation text NOT NULL DEFAULT '',
  grammar jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, id),
  UNIQUE (user_id, lexical_key),
  CHECK (jsonb_typeof(grammar) = 'object')
);
CREATE INDEX user_words_page_idx ON user_words (user_id, created_at DESC, id);
