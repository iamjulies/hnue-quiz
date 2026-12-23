-- Quiz Collections / Folders (Tuyển tập / Thư mục bộ đề)
-- Enables authors and Admins to group related quizzes into ordered series.

create or replace function public.is_app_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn');
$$;

create table if not exists public.quiz_collections (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(trim(title)) between 2 and 160),
  description text not null default '',
  course_id uuid null references public.courses(id) on delete set null,
  author_id uuid not null references public.profiles(id) on delete cascade,
  visibility text not null default 'public' check (visibility in ('public', 'private')),
  is_official boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.quiz_collection_items (
  collection_id uuid not null references public.quiz_collections(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  sort_order integer not null default 0,
  added_at timestamptz not null default now(),
  primary key (collection_id, quiz_id)
);

create index if not exists idx_quiz_collections_public_sort
  on public.quiz_collections (visibility, is_official desc, updated_at desc);

create index if not exists idx_quiz_collections_author
  on public.quiz_collections (author_id, updated_at desc);

create index if not exists idx_quiz_collections_course
  on public.quiz_collections (course_id)
  where course_id is not null;

create index if not exists idx_quiz_collection_items_order
  on public.quiz_collection_items (collection_id, sort_order asc, added_at asc);

create or replace function public.touch_quiz_collection_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_quiz_collections_updated_at on public.quiz_collections;
create trigger trg_quiz_collections_updated_at
  before update on public.quiz_collections
  for each row
  execute function public.touch_quiz_collection_updated_at();

alter table public.quiz_collections enable row level security;
alter table public.quiz_collection_items enable row level security;

-- SELECT: everyone can view public collections & their items; authors/admins can view private ones
drop policy if exists "Anyone can view public quiz collections or own private" on public.quiz_collections;
create policy "Anyone can view public quiz collections or own private"
  on public.quiz_collections
  for select
  to anon, authenticated
  using (
    visibility = 'public'
    or author_id = auth.uid()
    or public.is_app_admin()
  );

drop policy if exists "Anyone can view items of accessible quiz collections" on public.quiz_collection_items;
create policy "Anyone can view items of accessible quiz collections"
  on public.quiz_collection_items
  for select
  to anon, authenticated
  using (
    exists (
      select 1
      from public.quiz_collections c
      where c.id = collection_id
        and (
          c.visibility = 'public'
          or c.author_id = auth.uid()
          or public.is_app_admin()
        )
    )
  );

-- INSERT / UPDATE / DELETE on quiz_collections
drop policy if exists "Authors can create own non-official quiz collections or admins any" on public.quiz_collections;
create policy "Authors can create own non-official quiz collections or admins any"
  on public.quiz_collections
  for insert
  to authenticated
  with check (
    (author_id = auth.uid() and is_official = false)
    or public.is_app_admin()
  );

drop policy if exists "Authors can update own quiz collections or admins any" on public.quiz_collections;
create policy "Authors can update own quiz collections or admins any"
  on public.quiz_collections
  for update
  to authenticated
  using (
    author_id = auth.uid()
    or public.is_app_admin()
  )
  with check (
    (author_id = auth.uid() and is_official = false)
    or public.is_app_admin()
  );

drop policy if exists "Authors can delete own quiz collections or admins any" on public.quiz_collections;
create policy "Authors can delete own quiz collections or admins any"
  on public.quiz_collections
  for delete
  to authenticated
  using (
    author_id = auth.uid()
    or public.is_app_admin()
  );

-- INSERT / UPDATE / DELETE on quiz_collection_items
-- Regular authors can only add their own quizzes to their own collections;
-- Admins can add any public quiz (or their own) to any collection.
drop policy if exists "Authors can insert own quizzes into own collections or admins any public quiz" on public.quiz_collection_items;
create policy "Authors can insert own quizzes into own collections or admins any public quiz"
  on public.quiz_collection_items
  for insert
  to authenticated
  with check (
    exists (
      select 1
      from public.quiz_collections c
      where c.id = collection_id
        and (
          (
            c.author_id = auth.uid()
            and exists (
              select 1
              from public.quizzes q
              where q.id = quiz_id
                and q.author_id = auth.uid()
            )
          )
          or (
            public.is_app_admin()
            and exists (
              select 1
              from public.quizzes q
              where q.id = quiz_id
                and (q.visibility = 'public' or q.author_id = auth.uid())
            )
          )
        )
    )
  );

drop policy if exists "Authors can update items in own collections or admins any" on public.quiz_collection_items;
create policy "Authors can update items in own collections or admins any"
  on public.quiz_collection_items
  for update
  to authenticated
  using (
    exists (
      select 1
      from public.quiz_collections c
      where c.id = collection_id
        and (c.author_id = auth.uid() or public.is_app_admin())
    )
  )
  with check (
    exists (
      select 1
      from public.quiz_collections c
      where c.id = collection_id
        and (c.author_id = auth.uid() or public.is_app_admin())
    )
  );

drop policy if exists "Authors can delete items in own collections or admins any" on public.quiz_collection_items;
create policy "Authors can delete items in own collections or admins any"
  on public.quiz_collection_items
  for delete
  to authenticated
  using (
    exists (
      select 1
      from public.quiz_collections c
      where c.id = collection_id
        and (c.author_id = auth.uid() or public.is_app_admin())
    )
  );

grant select on public.quiz_collections, public.quiz_collection_items to anon, authenticated;
grant insert, update, delete on public.quiz_collections, public.quiz_collection_items to authenticated;
