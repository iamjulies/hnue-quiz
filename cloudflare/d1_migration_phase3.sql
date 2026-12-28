-- Phase 3 Migration: Weekly Leaderboard Snapshots table on Cloudflare D1
CREATE TABLE IF NOT EXISTS leaderboard_weekly_snapshots (
  week_key TEXT PRIMARY KEY,
  period_start TEXT NOT NULL,
  period_end TEXT NOT NULL,
  top_learners_json TEXT NOT NULL DEFAULT '[]',
  top_creators_json TEXT NOT NULL DEFAULT '[]',
  total_attempts INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_leaderboard_weekly_snapshots_start
  ON leaderboard_weekly_snapshots (period_start DESC);
