-- Dedicated wrong-question bank table so mistake tracking does not depend on
-- scanning a capped slice of attempt_answers or deleting attempt history on mastery.

CREATE TABLE IF NOT EXISTS public.wrong_bank (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  question_id uuid NOT NULL REFERENCES public.questions(id) ON DELETE CASCADE,
  quiz_id uuid NOT NULL REFERENCES public.quizzes(id) ON DELETE CASCADE,
  wrong_count integer NOT NULL DEFAULT 1,
  is_mastered boolean NOT NULL DEFAULT false,
  last_wrong_at timestamptz NOT NULL DEFAULT now(),
  last_practiced_at timestamptz,
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT wrong_bank_user_question_unique UNIQUE (user_id, question_id)
);

CREATE INDEX IF NOT EXISTS idx_wrong_bank_user_active
  ON public.wrong_bank (user_id, is_mastered, last_wrong_at DESC);

CREATE INDEX IF NOT EXISTS idx_wrong_bank_user_quiz_active
  ON public.wrong_bank (user_id, quiz_id, is_mastered);

ALTER TABLE public.wrong_bank ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "wrong_bank_select_own" ON public.wrong_bank;
CREATE POLICY "wrong_bank_select_own"
ON public.wrong_bank
FOR SELECT
TO authenticated
USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "wrong_bank_insert_own" ON public.wrong_bank;
CREATE POLICY "wrong_bank_insert_own"
ON public.wrong_bank
FOR INSERT
TO authenticated
WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "wrong_bank_update_own" ON public.wrong_bank;
CREATE POLICY "wrong_bank_update_own"
ON public.wrong_bank
FOR UPDATE
TO authenticated
USING ((SELECT auth.uid()) = user_id)
WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "wrong_bank_delete_own" ON public.wrong_bank;
CREATE POLICY "wrong_bank_delete_own"
ON public.wrong_bank
FOR DELETE
TO authenticated
USING ((SELECT auth.uid()) = user_id);

-- Backfill from existing attempt_answers for every (user_id, question_id) that has at least one wrong answer.
-- Preserve historical correctness: if the user's latest answer is now correct, mark is_mastered = true;
-- otherwise mark is_mastered = false so it appears immediately in their Wrong Bank.
WITH ranked_answers AS (
  SELECT
    a.user_id,
    aa.question_id,
    q.quiz_id,
    aa.is_correct,
    COALESCE(aa.created_at, a.completed_at) AS answered_at,
    ROW_NUMBER() OVER (
      PARTITION BY a.user_id, aa.question_id
      ORDER BY a.completed_at DESC, aa.created_at DESC
    ) AS rn
  FROM public.attempt_answers aa
  JOIN public.attempts a ON a.id = aa.attempt_id
  JOIN public.questions q ON q.id = aa.question_id
),
wrong_stats AS (
  SELECT
    user_id,
    question_id,
    COUNT(*) FILTER (WHERE is_correct = false)::integer AS wrong_count,
    MAX(answered_at) FILTER (WHERE is_correct = false) AS last_wrong_at,
    MAX(answered_at) AS last_practiced_at
  FROM ranked_answers
  GROUP BY user_id, question_id
  HAVING COUNT(*) FILTER (WHERE is_correct = false) > 0
),
latest_status AS (
  SELECT
    user_id,
    question_id,
    quiz_id,
    is_correct
  FROM ranked_answers
  WHERE rn = 1
)
INSERT INTO public.wrong_bank (
  user_id,
  question_id,
  quiz_id,
  wrong_count,
  is_mastered,
  last_wrong_at,
  last_practiced_at,
  updated_at
)
SELECT
  ws.user_id,
  ws.question_id,
  ls.quiz_id,
  ws.wrong_count,
  ls.is_correct AS is_mastered,
  COALESCE(ws.last_wrong_at, now()),
  ws.last_practiced_at,
  now()
FROM wrong_stats ws
JOIN latest_status ls
  ON ls.user_id = ws.user_id
 AND ls.question_id = ws.question_id
ON CONFLICT (user_id, question_id) DO UPDATE SET
  quiz_id = EXCLUDED.quiz_id,
  wrong_count = GREATEST(public.wrong_bank.wrong_count, EXCLUDED.wrong_count),
  is_mastered = EXCLUDED.is_mastered,
  last_wrong_at = GREATEST(public.wrong_bank.last_wrong_at, EXCLUDED.last_wrong_at),
  last_practiced_at = EXCLUDED.last_practiced_at,
  updated_at = now();
