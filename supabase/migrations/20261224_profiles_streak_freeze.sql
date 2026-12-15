alter table public.profiles
  add column if not exists streak_freeze_dates text[] not null default '{}';
