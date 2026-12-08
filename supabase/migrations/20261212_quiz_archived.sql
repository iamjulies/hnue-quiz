-- Add archive/legacy-form marker to quizzes without breaking existing attempts or mistake banks
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS is_archived boolean NOT NULL DEFAULT false;

CREATE INDEX IF NOT EXISTS idx_quizzes_is_archived
  ON public.quizzes (is_archived, created_at DESC);
