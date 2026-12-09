-- Add support for Phase 1 GDPT 2025 short_answer questions (Phần III) and decimal answers.

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS short_answers jsonb DEFAULT NULL;

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_question_type_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_question_type_check
    CHECK (question_type IN ('mcq', 'true_false', 'short_answer'));

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_options_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_options_check
    CHECK (
      question_type = 'short_answer'
      OR (
        jsonb_typeof(options) = 'array'
        AND jsonb_array_length(options) >= 2
      )
    );

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_tf_answers_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_tf_answers_valid_check
    CHECK (
      question_type <> 'true_false'
      OR (
        jsonb_typeof(tf_answers) = 'array'
        AND jsonb_array_length(tf_answers) BETWEEN 2 AND 10
      )
    );

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_short_answers_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_short_answers_valid_check
    CHECK (
      question_type <> 'short_answer'
      OR (
        jsonb_typeof(short_answers) = 'array'
        AND jsonb_array_length(short_answers) >= 1
      )
    );

ALTER TABLE public.attempt_answers
  ADD COLUMN IF NOT EXISTS short_answer_text text DEFAULT NULL;
