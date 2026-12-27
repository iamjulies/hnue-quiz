-- Cloudflare D1 Schema (SQLite) for HNUE Quiz User & Activity Tables
-- Target database: `hnue-quiz-public` (same D1 instance as `cloudflare/d1_schema.sql`)
-- Run once against D1 before running user data migration:
--   npx wrangler d1 execute hnue-quiz-public --remote --file=cloudflare/d1_schema_user.sql
--
-- Note on `quiz_hypes`: Quiz Hype in Supabase is stored directly on `public.quizzes.is_author_featured`
-- (already included in `cloudflare/d1_schema.sql`), not as a separate table.

PRAGMA foreign_keys = OFF;

-- 1. User Profiles (full personal + public fields, complementing `profiles_public`)
CREATE TABLE IF NOT EXISTS profiles (
  id TEXT PRIMARY KEY,
  full_name TEXT NOT NULL DEFAULT '',
  student_class TEXT NOT NULL DEFAULT '',
  faculty TEXT NOT NULL DEFAULT '',
  school TEXT NOT NULL DEFAULT 'Trường Đại học Sư phạm Hà Nội',
  bio TEXT NOT NULL DEFAULT '',
  avatar_url TEXT NOT NULL DEFAULT '',
  equipped_badge_id TEXT,
  weekly_goal INTEGER NOT NULL DEFAULT 7,
  streak_freeze_dates TEXT NOT NULL DEFAULT '[]', -- JSON array of YYYY-MM-DD strings
  study_note_code INTEGER,
  last_seen_at TEXT,
  show_active_status INTEGER NOT NULL DEFAULT 1,
  social_links TEXT NOT NULL DEFAULT '{}', -- JSON object
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_profiles_last_seen_at
  ON profiles (last_seen_at DESC);

CREATE INDEX IF NOT EXISTS idx_profiles_student_class
  ON profiles (student_class);

CREATE INDEX IF NOT EXISTS idx_profiles_faculty
  ON profiles (faculty);

-- 2. Quiz Attempts
CREATE TABLE IF NOT EXISTS attempts (
  id TEXT PRIMARY KEY,
  quiz_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'exam', -- 'exam' | 'study' | 'mistakes'
  score REAL NOT NULL DEFAULT 0,
  correct_count INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL DEFAULT 0,
  duration_seconds INTEGER NOT NULL DEFAULT 0,
  tab_switch_count INTEGER NOT NULL DEFAULT 0,
  omr_image_path TEXT,
  completed_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_attempts_user_completed
  ON attempts (user_id, completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_attempts_completed_at
  ON attempts (completed_at DESC);

CREATE INDEX IF NOT EXISTS idx_attempts_quiz_mode_completed
  ON attempts (quiz_id, mode, completed_at DESC);

-- 3. Per-question Attempt Answers
CREATE TABLE IF NOT EXISTS attempt_answers (
  id TEXT PRIMARY KEY,
  attempt_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  selected_index INTEGER,
  selected_indices TEXT, -- JSON array of integer indices
  tf_selected TEXT,      -- JSON array of booleans/nulls
  short_answer_text TEXT,
  match_answers TEXT,    -- JSON array of selected strings
  earned_ratio REAL NOT NULL DEFAULT 0,
  is_correct INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_attempt
  ON attempt_answers (attempt_id);

CREATE INDEX IF NOT EXISTS idx_attempt_answers_question
  ON attempt_answers (question_id);

-- 4. Wrong Bank (spaced-repetition / mistake tracking)
CREATE TABLE IF NOT EXISTS wrong_bank (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  wrong_count INTEGER NOT NULL DEFAULT 1,
  is_mastered INTEGER NOT NULL DEFAULT 0,
  last_wrong_at TEXT NOT NULL DEFAULT (datetime('now')),
  last_practiced_at TEXT,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_wrong_bank_user_active
  ON wrong_bank (user_id, is_mastered, last_wrong_at DESC);

CREATE INDEX IF NOT EXISTS idx_wrong_bank_user_quiz_active
  ON wrong_bank (user_id, quiz_id, is_mastered);

-- 5. Quiz Drafts (in-progress exam/study state)
CREATE TABLE IF NOT EXISTS quiz_drafts (
  user_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'study',
  draft_payload TEXT NOT NULL, -- JSON payload
  answered_count INTEGER NOT NULL DEFAULT 0,
  total_questions INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, quiz_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_drafts_user_updated
  ON quiz_drafts (user_id, updated_at DESC);

CREATE INDEX IF NOT EXISTS idx_quiz_drafts_updated_at
  ON quiz_drafts (updated_at DESC);

-- 6. Notifications
CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  actor_id TEXT,
  type TEXT NOT NULL,
  quiz_id TEXT,
  metadata TEXT NOT NULL DEFAULT '{}', -- JSON object
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_notifications_user_created
  ON notifications (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_user_unread
  ON notifications (user_id, is_read, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_notifications_antispam
  ON notifications (user_id, actor_id, quiz_id, type, created_at DESC);

-- 7. Quiz Bookmarks
CREATE TABLE IF NOT EXISTS quiz_bookmarks (
  user_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (user_id, quiz_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_bookmarks_user_created
  ON quiz_bookmarks (user_id, created_at DESC);

-- 8. Question Bookmarks
CREATE TABLE IF NOT EXISTS question_bookmarks (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_question_bookmarks_user_created
  ON question_bookmarks (user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_question_bookmarks_user_quiz
  ON question_bookmarks (user_id, quiz_id);

-- 9. User Follows
CREATE TABLE IF NOT EXISTS user_follows (
  follower_id TEXT NOT NULL,
  following_id TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (follower_id, following_id)
);

CREATE INDEX IF NOT EXISTS idx_user_follows_following
  ON user_follows (following_id);

-- 10. Question Reports
CREATE TABLE IF NOT EXISTS question_reports (
  id TEXT PRIMARY KEY,
  question_id TEXT NOT NULL,
  reporter_id TEXT NOT NULL,
  reason TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open', -- 'open' | 'resolved'
  resolution_note TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_question_reports_question_status
  ON question_reports (question_id, status);

CREATE INDEX IF NOT EXISTS idx_question_reports_status_created
  ON question_reports (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_question_reports_reporter
  ON question_reports (reporter_id, created_at DESC);

-- 11. User AI Settings
CREATE TABLE IF NOT EXISTS user_ai_settings (
  user_id TEXT PRIMARY KEY,
  gemini_api_key TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 12. Paid Collection Orders
CREATE TABLE IF NOT EXISTS collection_orders (
  id TEXT PRIMARY KEY,
  collection_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  order_code TEXT NOT NULL UNIQUE,
  amount_vnd INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'pending', -- 'pending' | 'paid' | 'cancelled'
  buyer_confirmed_at TEXT,
  activated_by TEXT,
  activated_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_collection_orders_user_status
  ON collection_orders (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_orders_status_created
  ON collection_orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_orders_collection
  ON collection_orders (collection_id, status);

-- 13. Paid Collection Unlocks
CREATE TABLE IF NOT EXISTS collection_unlocks (
  collection_id TEXT NOT NULL,
  user_id TEXT NOT NULL,
  order_id TEXT,
  unlocked_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (collection_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_unlocks_user
  ON collection_unlocks (user_id, unlocked_at DESC);

-- 14. Friend Messages (Direct study pings & chat)
CREATE TABLE IF NOT EXISTS friend_messages (
  id TEXT PRIMARY KEY,
  sender_id TEXT NOT NULL,
  recipient_id TEXT NOT NULL,
  msg_code INTEGER,
  custom_text TEXT,
  quiz_id TEXT,
  reply_to_id TEXT,
  reaction TEXT,
  is_read INTEGER NOT NULL DEFAULT 0,
  edited_at TEXT,
  recalled_at TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_friend_messages_pair_created
  ON friend_messages (sender_id, recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_friend_messages_recipient_unread
  ON friend_messages (recipient_id, is_read);

CREATE INDEX IF NOT EXISTS idx_friend_messages_recipient_created
  ON friend_messages (recipient_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_friend_messages_sender_created
  ON friend_messages (sender_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_friend_messages_reply_to
  ON friend_messages (reply_to_id);
