-- Add GDPT 2025 True/False (4 sub-statements a, b, c, d) question support
-- 100% backward compatible with existing 'mcq' questions and attempts.

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS question_type text NOT NULL DEFAULT 'mcq',
  ADD COLUMN IF NOT EXISTS tf_answers jsonb;

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_question_type_check,
  DROP CONSTRAINT IF EXISTS questions_tf_answers_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_question_type_check
    CHECK (question_type IN ('mcq', 'true_false')),
  ADD CONSTRAINT questions_tf_answers_valid_check
    CHECK (
      question_type = 'mcq'
      OR (
        jsonb_typeof(tf_answers) = 'array'
        AND jsonb_array_length(tf_answers) = 4
      )
    );

ALTER TABLE public.attempt_answers
  ADD COLUMN IF NOT EXISTS tf_selected jsonb,
  ADD COLUMN IF NOT EXISTS earned_ratio numeric(4,2) NOT NULL DEFAULT 0;

UPDATE public.attempt_answers
SET earned_ratio = 1.00
WHERE is_correct = true AND earned_ratio = 0;
