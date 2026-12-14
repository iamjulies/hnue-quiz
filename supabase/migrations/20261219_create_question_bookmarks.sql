CREATE TABLE IF NOT EXISTS public.question_bookmarks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_question_bookmarks_user_created
  ON public.question_bookmarks (user_id, created_at DESC);

ALTER TABLE public.question_bookmarks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users can view own question bookmarks" ON public.question_bookmarks;
CREATE POLICY "Users can view own question bookmarks"
  ON public.question_bookmarks FOR SELECT
  USING (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can insert own question bookmarks" ON public.question_bookmarks;
CREATE POLICY "Users can insert own question bookmarks"
  ON public.question_bookmarks FOR INSERT
  WITH CHECK (auth.uid() = user_id);

DROP POLICY IF EXISTS "Users can delete own question bookmarks" ON public.question_bookmarks;
CREATE POLICY "Users can delete own question bookmarks"
  ON public.question_bookmarks FOR DELETE
  USING (auth.uid() = user_id);
