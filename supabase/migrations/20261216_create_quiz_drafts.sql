CREATE TABLE IF NOT EXISTS public.quiz_drafts (
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  mode text NOT NULL DEFAULT 'study',
  draft_payload jsonb NOT NULL,
  answered_count integer NOT NULL DEFAULT 0,
  total_questions integer NOT NULL DEFAULT 0,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, quiz_id)
);

CREATE INDEX IF NOT EXISTS idx_quiz_drafts_user_updated
  ON public.quiz_drafts (user_id, updated_at DESC);

ALTER TABLE public.quiz_drafts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own quiz drafts" ON public.quiz_drafts;
CREATE POLICY "Users can view own quiz drafts"
  ON public.quiz_drafts FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own quiz drafts" ON public.quiz_drafts;
CREATE POLICY "Users can insert own quiz drafts"
  ON public.quiz_drafts FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can update own quiz drafts" ON public.quiz_drafts;
CREATE POLICY "Users can update own quiz drafts"
  ON public.quiz_drafts FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own quiz drafts" ON public.quiz_drafts;
CREATE POLICY "Users can delete own quiz drafts"
  ON public.quiz_drafts FOR DELETE
  USING (auth.uid() = user_id);
