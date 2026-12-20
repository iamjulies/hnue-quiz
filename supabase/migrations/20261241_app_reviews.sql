-- App Reviews / Feedback (CH Play / App Store style)
create table if not exists public.app_reviews (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  tags text[] not null default '{}',
  comment text not null default '' check (char_length(comment) <= 800),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists app_reviews_updated_idx
  on public.app_reviews (updated_at desc);

alter table public.app_reviews enable row level security;

drop policy if exists "Anyone can view app reviews" on public.app_reviews;
create policy "Anyone can view app reviews"
  on public.app_reviews
  for select
  using (true);

drop policy if exists "Authenticated users can insert own review" on public.app_reviews;
create policy "Authenticated users can insert own review"
  on public.app_reviews
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can update own review" on public.app_reviews;
create policy "Authenticated users can update own review"
  on public.app_reviews
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can delete own review" on public.app_reviews;
create policy "Authenticated users can delete own review"
  on public.app_reviews
  for delete
  to authenticated
  using (auth.uid() = user_id);
