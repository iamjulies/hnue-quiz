-- Add purpose column ('learn_new' | 'exam', default 'exam') to quizzes
alter table public.quizzes
  add column if not exists purpose text not null default 'exam' check (purpose in ('learn_new', 'exam'));
