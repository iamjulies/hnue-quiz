-- Add quiz-level difficulty classification ('easy' = Cơ bản, 'medium' = Trung bình, 'hard' = Nâng cao)
ALTER TABLE public.quizzes
  ADD COLUMN IF NOT EXISTS difficulty TEXT NOT NULL DEFAULT 'medium';

ALTER TABLE public.quizzes
  DROP CONSTRAINT IF EXISTS quizzes_difficulty_valid_check;

ALTER TABLE public.quizzes
  ADD CONSTRAINT quizzes_difficulty_valid_check
  CHECK (difficulty IN ('easy', 'medium', 'hard'));

CREATE INDEX IF NOT EXISTS idx_quizzes_difficulty
  ON public.quizzes (difficulty);

-- Backfill existing quizzes based on explicit title tags or question difficulty distribution
UPDATE public.quizzes q
SET difficulty = CASE
  WHEN q.title ~* '\(\s*(?:khó|nâng\s*cao)\s*\)' THEN 'hard'
  WHEN q.title ~* '\(\s*(?:cơ\s*bản|dễ)\s*\)' THEN 'easy'
  ELSE COALESCE((
    SELECT CASE
      WHEN COUNT(*) = 0 THEN 'medium'
      WHEN COUNT(*) FILTER (WHERE qu.difficulty = 'hard') * 2 > COUNT(*)
        OR (
          COUNT(*) FILTER (WHERE qu.difficulty = 'hard') * 2 = COUNT(*)
          AND COUNT(*) FILTER (WHERE qu.difficulty = 'hard') > COUNT(*) FILTER (WHERE qu.difficulty = 'medium')
          AND COUNT(*) FILTER (WHERE qu.difficulty = 'hard') > COUNT(*) FILTER (WHERE qu.difficulty = 'easy')
        ) THEN 'hard'
      WHEN COUNT(*) FILTER (WHERE qu.difficulty = 'easy') * 2 > COUNT(*)
        OR (
          COUNT(*) FILTER (WHERE qu.difficulty = 'easy') * 2 = COUNT(*)
          AND COUNT(*) FILTER (WHERE qu.difficulty = 'easy') > COUNT(*) FILTER (WHERE qu.difficulty = 'medium')
          AND COUNT(*) FILTER (WHERE qu.difficulty = 'easy') > COUNT(*) FILTER (WHERE qu.difficulty = 'hard')
        ) THEN 'easy'
      ELSE 'medium'
    END
    FROM public.questions qu
    WHERE qu.quiz_id = q.id
  ), 'medium')
END;
