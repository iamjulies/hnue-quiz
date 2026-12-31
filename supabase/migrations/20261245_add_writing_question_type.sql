-- Allow 'writing' question_type (Cambridge B1 PET Writing Part 1 & Part 2)
alter table public.questions
  drop constraint if exists questions_question_type_check;

alter table public.questions
  add constraint questions_question_type_check
    check (
      question_type in (
        'mcq',
        'true_false',
        'short_answer',
        'multi_select',
        'dropdown_match',
        'writing'
      )
    );

alter table public.questions
  drop constraint if exists questions_options_check;

alter table public.questions
  add constraint questions_options_check
    check (
      question_type in ('short_answer', 'dropdown_match', 'writing')
      or (jsonb_typeof(options) = 'array' and jsonb_array_length(options) >= 2)
    );
