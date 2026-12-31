-- Cloudflare D1 Schema (SQLite) for hnue-quiz-public (Read-Replica)
-- Covers 7 public tables + profiles_public mirror for fast author joins without Supabase Egress.

CREATE TABLE IF NOT EXISTS profiles_public (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  student_class TEXT NOT NULL DEFAULT '',
  school TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_public_name
  ON profiles_public (full_name);

CREATE TABLE IF NOT EXISTS courses (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  icon TEXT NOT NULL DEFAULT '',
  color TEXT NOT NULL DEFAULT '',
  is_official INTEGER NOT NULL DEFAULT 0,
  school TEXT,
  created_by TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_courses_official_code
  ON courses (is_official DESC, code ASC);

CREATE TABLE IF NOT EXISTS quizzes (
  id TEXT PRIMARY KEY,
  course_id TEXT,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  author_id TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  share_code TEXT NOT NULL DEFAULT '',
  time_limit_minutes INTEGER NOT NULL DEFAULT 15,
  shuffle_questions INTEGER NOT NULL DEFAULT 1,
  shuffle_options INTEGER NOT NULL DEFAULT 1,
  source_type TEXT NOT NULL DEFAULT 'manual',
  difficulty TEXT NOT NULL DEFAULT 'medium',
  language TEXT NOT NULL DEFAULT 'vi',
  purpose TEXT NOT NULL DEFAULT 'exam',
  grade_level TEXT,
  is_official INTEGER NOT NULL DEFAULT 0,
  is_archived INTEGER NOT NULL DEFAULT 0,
  is_author_featured INTEGER NOT NULL DEFAULT 0,
  question_count INTEGER NOT NULL DEFAULT 0,
  question_types_summary TEXT NOT NULL DEFAULT '{}',
  attempt_count INTEGER NOT NULL DEFAULT 0,
  rating_avg REAL NOT NULL DEFAULT 0,
  rating_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_quizzes_public_updated
  ON quizzes (visibility, is_archived, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_quizzes_course
  ON quizzes (course_id, visibility, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_quizzes_share_code
  ON quizzes (share_code);

CREATE TABLE IF NOT EXISTS questions (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  question_type TEXT NOT NULL DEFAULT 'mcq',
  passage TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL,
  options TEXT NOT NULL DEFAULT '[]',
  option_images TEXT,
  option_image_prompts TEXT,
  correct_index INTEGER NOT NULL DEFAULT 0,
  correct_indices TEXT,
  tf_answers TEXT,
  short_answers TEXT,
  match_items TEXT,
  explanation TEXT NOT NULL DEFAULT '',
  difficulty TEXT NOT NULL DEFAULT 'medium',
  image_url TEXT,
  order_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_questions_quiz_order
  ON questions (quiz_id, order_index ASC);

CREATE TABLE IF NOT EXISTS study_notes (
  id TEXT PRIMARY KEY,
  course_id TEXT NOT NULL,
  title TEXT NOT NULL,
  summary TEXT NOT NULL DEFAULT '',
  content TEXT NOT NULL DEFAULT '',
  author_id TEXT,
  is_official INTEGER NOT NULL DEFAULT 0,
  language TEXT NOT NULL DEFAULT 'vi',
  grade_level TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notes_course
  ON study_notes (course_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_notes_updated
  ON study_notes (updated_at DESC);

CREATE TABLE IF NOT EXISTS quiz_collections (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  course_id TEXT,
  author_id TEXT NOT NULL,
  visibility TEXT NOT NULL DEFAULT 'public',
  is_official INTEGER NOT NULL DEFAULT 0,
  price_vnd INTEGER NOT NULL DEFAULT 0,
  preview_quiz_count INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_collections_public
  ON quiz_collections (visibility, is_official DESC, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_collections_course
  ON quiz_collections (course_id);

CREATE TABLE IF NOT EXISTS quiz_collection_items (
  collection_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  added_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (collection_id, quiz_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_items_col
  ON quiz_collection_items (collection_id, sort_order ASC, added_at ASC);

CREATE TABLE IF NOT EXISTS preset_messages (
  code INTEGER PRIMARY KEY,
  label TEXT NOT NULL,
  category TEXT NOT NULL DEFAULT 'quick',
  sort_order INTEGER NOT NULL DEFAULT 0,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_preset_messages_active
  ON preset_messages (is_active, sort_order ASC, code ASC);

CREATE TABLE IF NOT EXISTS donations (
  id TEXT PRIMARY KEY,
  user_id TEXT,
  donor_name TEXT NOT NULL DEFAULT '',
  is_anonymous INTEGER NOT NULL DEFAULT 0,
  amount INTEGER NOT NULL DEFAULT 0,
  package_code TEXT NOT NULL DEFAULT 'mi_tre_em',
  transfer_code TEXT NOT NULL DEFAULT '',
  sepay_tx_id TEXT,
  status TEXT NOT NULL DEFAULT 'paid',
  source TEXT NOT NULL DEFAULT 'sepay',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  paid_at TEXT
);

CREATE INDEX IF NOT EXISTS idx_donations_status_paid
  ON donations (status, paid_at DESC, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_donations_user_id
  ON donations (user_id);

CREATE TABLE IF NOT EXISTS quiz_ratings (
  quiz_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  rating INTEGER NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (quiz_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_ratings_quiz_updated
  ON quiz_ratings (quiz_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_quiz_ratings_updated
  ON quiz_ratings (updated_at DESC);

CREATE TABLE IF NOT EXISTS app_reviews (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL UNIQUE,
  rating INTEGER NOT NULL,
  tags TEXT NOT NULL DEFAULT '[]',
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_app_reviews_rating_updated
  ON app_reviews (rating, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_app_reviews_updated
  ON app_reviews (updated_at DESC);
