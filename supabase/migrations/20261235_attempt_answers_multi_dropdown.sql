-- Add selected_indices and match_answers to public.attempt_answers for multi_select and dropdown_match review.

ALTER TABLE public.attempt_answers
  ADD COLUMN IF NOT EXISTS selected_indices integer[] DEFAULT NULL,
  ADD COLUMN IF NOT EXISTS match_answers jsonb DEFAULT NULL;
