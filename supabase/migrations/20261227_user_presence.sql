alter table public.profiles
  add column if not exists last_seen_at timestamptz default now(),
  add column if not exists show_active_status boolean not null default true;
