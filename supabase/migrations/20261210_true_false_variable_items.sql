-- Extend true_false questions to support 2-10 sub-statements (a-j) while keeping 4-item backward compatibility.

ALTER TABLE public.questions
  DROP CONSTRAINT IF EXISTS questions_tf_answers_valid_check;

ALTER TABLE public.questions
  ADD CONSTRAINT questions_tf_answers_valid_check
    CHECK (
      question_type = 'mcq'
      OR (
        jsonb_typeof(tf_answers) = 'array'
        AND jsonb_array_length(tf_answers) BETWEEN 2 AND 10
      )
    );
