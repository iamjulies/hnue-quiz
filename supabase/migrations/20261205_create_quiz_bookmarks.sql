-- Create public.quiz_bookmarks table with RLS policies for authenticated users
create table if not exists public.quiz_bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, quiz_id)
);

alter table public.quiz_bookmarks enable row level security;

drop policy if exists "Users can view their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can view their own quiz bookmarks"
  on public.quiz_bookmarks
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can create their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can create their own quiz bookmarks"
  on public.quiz_bookmarks
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can delete their own quiz bookmarks"
  on public.quiz_bookmarks
  for delete
  using (auth.uid() = user_id);

create index if not exists idx_quiz_bookmarks_user_created
  on public.quiz_bookmarks (user_id, created_at desc);
