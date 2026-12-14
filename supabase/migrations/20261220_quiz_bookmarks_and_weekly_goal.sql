-- Create quiz_bookmarks table if it does not exist yet
create table if not exists public.quiz_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint quiz_bookmarks_user_quiz_unique unique (user_id, quiz_id)
);

create index if not exists idx_quiz_bookmarks_user_created
  on public.quiz_bookmarks (user_id, created_at desc);

alter table public.quiz_bookmarks enable row level security;

drop policy if exists "Users can view their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can view their own quiz bookmarks"
  on public.quiz_bookmarks for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can insert their own quiz bookmarks"
  on public.quiz_bookmarks for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can delete their own quiz bookmarks"
  on public.quiz_bookmarks for delete
  using (auth.uid() = user_id);

-- Add weekly_goal column to profiles for cross-device / cross-domain sync
alter table public.profiles
  add column if not exists weekly_goal integer not null default 5;
