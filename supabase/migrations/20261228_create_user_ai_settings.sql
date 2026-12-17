create table if not exists public.user_ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gemini_api_key text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.user_ai_settings enable row level security;

drop policy if exists "Users can view own AI settings" on public.user_ai_settings;
create policy "Users can view own AI settings"
  on public.user_ai_settings
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can insert own AI settings" on public.user_ai_settings;
create policy "Users can insert own AI settings"
  on public.user_ai_settings
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own AI settings" on public.user_ai_settings;
create policy "Users can update own AI settings"
  on public.user_ai_settings
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own AI settings" on public.user_ai_settings;
create policy "Users can delete own AI settings"
  on public.user_ai_settings
  for delete
  using (auth.uid() = user_id);
