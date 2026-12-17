create table if not exists public.donations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid null references public.profiles(id) on delete set null,
  donor_name text not null,
  is_anonymous boolean not null default false,
  amount integer not null check (amount > 0),
  package_code text not null default 'mi_tre_em',
  transfer_code text unique not null,
  sepay_tx_id text unique null,
  status text not null default 'pending' check (status in ('pending', 'paid')),
  source text not null default 'sepay' check (source in ('sepay', 'manual')),
  note text not null default '',
  created_at timestamptz not null default now(),
  paid_at timestamptz null
);

create index if not exists donations_status_paid_at_idx
  on public.donations (status, paid_at desc, created_at desc);

create index if not exists donations_user_id_idx
  on public.donations (user_id)
  where user_id is not null;

alter table public.donations enable row level security;

drop policy if exists "Public can view paid donations and owners or admin can view pending" on public.donations;
create policy "Public can view paid donations and owners or admin can view pending"
  on public.donations
  for select
  using (
    status = 'paid'
    or (auth.uid() is not null and auth.uid() = user_id)
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  );

drop policy if exists "Anyone can create pending donation and admin can insert any" on public.donations;
create policy "Anyone can create pending donation and admin can insert any"
  on public.donations
  for insert
  with check (
    (
      status = 'pending'
      and source = 'sepay'
      and paid_at is null
      and sepay_tx_id is null
      and (
        (auth.uid() is null and user_id is null)
        or (auth.uid() is not null and (user_id is null or user_id = auth.uid()))
      )
    )
    or lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  );

drop policy if exists "Only admin can update donations" on public.donations;
create policy "Only admin can update donations"
  on public.donations
  for update
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  )
  with check (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  );

drop policy if exists "Only admin can delete donations" on public.donations;
create policy "Only admin can delete donations"
  on public.donations
  for delete
  using (
    lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  );

do $$
begin
  alter publication supabase_realtime add table public.donations;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;
