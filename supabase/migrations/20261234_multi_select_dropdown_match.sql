-- Add support for multi_select and dropdown_match question types (Phase 1: schema, scoring, editor, preview).

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS correct_indices integer[] DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS match_items jsonb DEFAULT NULL;

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_question_type_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_question_type_check
    CHECK (question_type IN ('mcq', 'true_false', 'short_answer', 'multi_select', 'dropdown_match'));

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_options_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_options_check
    CHECK (
      question_type IN ('short_answer', 'dropdown_match')
      OR (
        jsonb_typeof(options) = 'array'
        AND jsonb_array_length(options) >= 2
      )
    );

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_correct_indices_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_correct_indices_valid_check
    CHECK (
      question_type <> 'multi_select'
      OR (
        correct_indices IS NOT NULL
        AND array_length(correct_indices, 1) >= 1
      )
    );

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_match_items_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_match_items_valid_check
    CHECK (
      question_type <> 'dropdown_match'
      OR (
        jsonb_typeof(match_items) = 'array'
        AND jsonb_array_length(match_items) >= 2
      )
    );
