-- Add quiz language column ('vi' | 'en', default 'vi') for CLC / English-medium classes
alter table public.quizzes
  add column if not exists language text not null default 'vi' check (language in ('vi', 'en'));
