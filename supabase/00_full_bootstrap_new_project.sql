-- ============================================================================
-- HNUE QUIZ — FULL DATABASE BOOTSTRAP FOR NEW SUPABASE PROJECT
-- Target project: tmkhcachbvsrzfvisrub
-- Idempotent: safe to run once on an empty Supabase project (or re-run safely).
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Helper: Admin email check
-- ----------------------------------------------------------------------------
create or replace function public.is_app_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in (
    'duwchao@gmail.com',
    'stu765211004@hnue.edu.vn'
  );
$$;

-- ----------------------------------------------------------------------------
-- 2. PROFILES (with auto-create trigger on auth.users)
-- ----------------------------------------------------------------------------
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text not null default '',
  student_class text not null default '',
  faculty text not null default '',
  school text not null default 'Trường Đại học Sư phạm Hà Nội',
  bio text not null default '',
  avatar_url text not null default '',
  equipped_badge_id text null,
  weekly_goal integer not null default 7,
  streak_freeze_dates text[] not null default '{}',
  study_note_code smallint null,
  last_seen_at timestamptz null,
  show_active_status boolean not null default true,
  social_links jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;

drop policy if exists "Public can view profiles" on public.profiles;
create policy "Public can view profiles"
  on public.profiles
  for select
  using (true);

drop policy if exists "Users can insert own profile" on public.profiles;
create policy "Users can insert own profile"
  on public.profiles
  for insert
  to authenticated
  with check (auth.uid() = id);

drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile"
  on public.profiles
  for update
  to authenticated
  using (auth.uid() = id)
  with check (auth.uid() = id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, avatar_url)
  values (
    new.id,
    coalesce(
      nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
      nullif(trim(new.raw_user_meta_data ->> 'name'), ''),
      split_part(coalesce(new.email, ''), '@', 1),
      'Thành viên'
    ),
    coalesce(new.raw_user_meta_data ->> 'avatar_url', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row
  execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
-- 3. COURSES
-- ----------------------------------------------------------------------------
create table if not exists public.courses (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  category text not null default 'Khác',
  description text not null default '',
  icon text not null default 'BookOpen',
  color text not null default 'indigo',
  is_official boolean not null default false,
  school text null default 'Trường Đại học Sư phạm Hà Nội',
  created_by uuid null references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);

alter table public.courses enable row level security;

drop policy if exists "Public can view courses" on public.courses;
create policy "Public can view courses"
  on public.courses
  for select
  using (true);

drop policy if exists "Authenticated users can create courses" on public.courses;
create policy "Authenticated users can create courses"
  on public.courses
  for insert
  to authenticated
  with check (auth.uid() = created_by or created_by is null);

drop policy if exists "Creators and admins can update courses" on public.courses;
create policy "Creators and admins can update courses"
  on public.courses
  for update
  to authenticated
  using (auth.uid() = created_by or public.is_app_admin())
  with check (auth.uid() = created_by or public.is_app_admin());

drop policy if exists "Creators and admins can delete courses" on public.courses;
create policy "Creators and admins can delete courses"
  on public.courses
  for delete
  to authenticated
  using (auth.uid() = created_by or public.is_app_admin());

-- ----------------------------------------------------------------------------
-- 4. STUDY NOTES
-- ----------------------------------------------------------------------------
create table if not exists public.study_notes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid not null references public.courses(id) on delete cascade,
  title text not null,
  summary text not null default '',
  content text not null default '',
  author_id uuid null references public.profiles(id) on delete set null,
  is_official boolean not null default false,
  language text not null default 'vi' check (language in ('vi', 'en')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists study_notes_course_idx
  on public.study_notes (course_id, created_at desc);

alter table public.study_notes enable row level security;

drop policy if exists "Public can view study notes" on public.study_notes;
create policy "Public can view study notes"
  on public.study_notes
  for select
  using (true);

drop policy if exists "Authenticated users can insert study notes" on public.study_notes;
create policy "Authenticated users can insert study notes"
  on public.study_notes
  for insert
  to authenticated
  with check (auth.uid() = author_id);

drop policy if exists "Authors and admins can update study notes" on public.study_notes;
create policy "Authors and admins can update study notes"
  on public.study_notes
  for update
  to authenticated
  using (auth.uid() = author_id or public.is_app_admin())
  with check (auth.uid() = author_id or public.is_app_admin());

drop policy if exists "Authors and admins can delete study notes" on public.study_notes;
create policy "Authors and admins can delete study notes"
  on public.study_notes
  for delete
  to authenticated
  using (auth.uid() = author_id or public.is_app_admin());

-- ----------------------------------------------------------------------------
-- 5. QUIZZES
-- ----------------------------------------------------------------------------
create table if not exists public.quizzes (
  id uuid primary key default gen_random_uuid(),
  course_id uuid null references public.courses(id) on delete set null,
  title text not null,
  description text not null default '',
  author_id uuid null references public.profiles(id) on delete set null,
  visibility text not null default 'public' check (visibility in ('public', 'unlisted', 'private')),
  share_code text not null unique,
  time_limit_minutes integer not null default 45,
  shuffle_questions boolean not null default true,
  shuffle_options boolean not null default true,
  source_type text not null default 'manual' check (source_type in ('ai', 'prompt', 'manual', 'official')),
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  language text not null default 'vi' check (language in ('vi', 'en')),
  purpose text not null default 'exam' check (purpose in ('learn_new', 'exam')),
  is_official boolean not null default false,
  is_archived boolean not null default false,
  is_author_featured boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists quizzes_visibility_archived_created_idx
  on public.quizzes (visibility, is_archived, created_at desc);

create index if not exists quizzes_author_idx
  on public.quizzes (author_id, created_at desc);

create index if not exists quizzes_course_idx
  on public.quizzes (course_id);

alter table public.quizzes enable row level security;

drop policy if exists "Public can view public and unlisted quizzes" on public.quizzes;
create policy "Public can view public and unlisted quizzes"
  on public.quizzes
  for select
  using (
    visibility in ('public', 'unlisted')
    or (auth.uid() is not null and auth.uid() = author_id)
    or public.is_app_admin()
  );

drop policy if exists "Authenticated users can insert own quizzes" on public.quizzes;
create policy "Authenticated users can insert own quizzes"
  on public.quizzes
  for insert
  to authenticated
  with check (auth.uid() = author_id or public.is_app_admin());

drop policy if exists "Authors and admins can update quizzes" on public.quizzes;
create policy "Authors and admins can update quizzes"
  on public.quizzes
  for update
  to authenticated
  using (auth.uid() = author_id or public.is_app_admin())
  with check (auth.uid() = author_id or public.is_app_admin());

drop policy if exists "Authors and admins can delete quizzes" on public.quizzes;
create policy "Authors and admins can delete quizzes"
  on public.quizzes
  for delete
  to authenticated
  using (auth.uid() = author_id or public.is_app_admin());

-- ----------------------------------------------------------------------------
-- 6. QUESTIONS
-- ----------------------------------------------------------------------------
create table if not exists public.questions (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  question_type text not null default 'mcq',
  passage text null,
  content text not null,
  options jsonb not null default '[]'::jsonb,
  correct_index integer not null default 0,
  correct_indices integer[] null,
  tf_answers jsonb null,
  short_answers jsonb null,
  match_items jsonb null,
  explanation text not null default '',
  difficulty text not null default 'medium' check (difficulty in ('easy', 'medium', 'hard')),
  image_url text null,
  order_index integer not null default 0,
  created_at timestamptz not null default now(),
  constraint questions_question_type_check
    check (question_type in ('mcq', 'true_false', 'short_answer', 'multi_select', 'dropdown_match')),
  constraint questions_options_check
    check (
      question_type in ('short_answer', 'dropdown_match')
      or (jsonb_typeof(options) = 'array' and jsonb_array_length(options) >= 2)
    ),
  constraint questions_correct_indices_valid_check
    check (
      question_type <> 'multi_select'
      or (correct_indices is not null and array_length(correct_indices, 1) >= 1)
    ),
  constraint questions_match_items_valid_check
    check (
      question_type <> 'dropdown_match'
      or (jsonb_typeof(match_items) = 'array' and jsonb_array_length(match_items) >= 2)
    )
);

create index if not exists questions_quiz_order_idx
  on public.questions (quiz_id, order_index asc);

alter table public.questions enable row level security;

drop policy if exists "Public can view questions of accessible quizzes" on public.questions;
create policy "Public can view questions of accessible quizzes"
  on public.questions
  for select
  using (
    public.is_app_admin()
    or exists (
      select 1
      from public.quizzes q
      where q.id = quiz_id
        and (
          q.visibility in ('public', 'unlisted')
          or (auth.uid() is not null and q.author_id = auth.uid())
        )
    )
  );

drop policy if exists "Authors and admins can insert questions" on public.questions;
create policy "Authors and admins can insert questions"
  on public.questions
  for insert
  to authenticated
  with check (
    public.is_app_admin()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and q.author_id = auth.uid()
    )
  );

drop policy if exists "Authors and admins can update questions" on public.questions;
create policy "Authors and admins can update questions"
  on public.questions
  for update
  to authenticated
  using (
    public.is_app_admin()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and q.author_id = auth.uid()
    )
  )
  with check (
    public.is_app_admin()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and q.author_id = auth.uid()
    )
  );

drop policy if exists "Authors and admins can delete questions" on public.questions;
create policy "Authors and admins can delete questions"
  on public.questions
  for delete
  to authenticated
  using (
    public.is_app_admin()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and q.author_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 7. ATTEMPTS & ATTEMPT_ANSWERS
-- ----------------------------------------------------------------------------
create table if not exists public.attempts (
  id uuid primary key default gen_random_uuid(),
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  mode text not null default 'exam' check (mode in ('exam', 'study', 'mistakes')),
  score numeric not null default 0,
  correct_count integer not null default 0,
  total_questions integer not null default 0,
  duration_seconds integer not null default 0,
  tab_switch_count integer not null default 0,
  omr_image_path text null,
  completed_at timestamptz not null default now()
);

create index if not exists attempts_user_completed_idx
  on public.attempts (user_id, completed_at desc);

create index if not exists attempts_completed_at_desc_idx
  on public.attempts (completed_at desc);

create index if not exists attempts_quiz_mode_completed_idx
  on public.attempts (quiz_id, mode, completed_at desc);

alter table public.attempts enable row level security;

drop policy if exists "Public can view attempts for leaderboard and own history" on public.attempts;
create policy "Public can view attempts for leaderboard and own history"
  on public.attempts
  for select
  using (
    (auth.uid() is not null and auth.uid() = user_id)
    or public.is_app_admin()
    or exists (
      select 1 from public.quizzes q
      where q.id = quiz_id and q.visibility = 'public'
    )
  );

drop policy if exists "Users can insert own attempts" on public.attempts;
create policy "Users can insert own attempts"
  on public.attempts
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own attempts" on public.attempts;
create policy "Users can update own attempts"
  on public.attempts
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own attempts" on public.attempts;
create policy "Users can delete own attempts"
  on public.attempts
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.attempt_answers (
  id uuid primary key default gen_random_uuid(),
  attempt_id uuid not null references public.attempts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  selected_index integer null,
  selected_indices integer[] null,
  tf_selected jsonb null,
  short_answer_text text null,
  match_answers jsonb null,
  earned_ratio numeric not null default 0,
  is_correct boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists attempt_answers_attempt_idx
  on public.attempt_answers (attempt_id);

create index if not exists attempt_answers_question_id_idx
  on public.attempt_answers (question_id);

alter table public.attempt_answers enable row level security;

drop policy if exists "Users can view own attempt answers" on public.attempt_answers;
create policy "Users can view own attempt answers"
  on public.attempt_answers
  for select
  to authenticated
  using (
    public.is_app_admin()
    or exists (
      select 1 from public.attempts a
      where a.id = attempt_id and a.user_id = auth.uid()
    )
  );

drop policy if exists "Users can insert own attempt answers" on public.attempt_answers;
create policy "Users can insert own attempt answers"
  on public.attempt_answers
  for insert
  to authenticated
  with check (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id and a.user_id = auth.uid()
    )
  );

drop policy if exists "Users can delete own attempt answers" on public.attempt_answers;
create policy "Users can delete own attempt answers"
  on public.attempt_answers
  for delete
  to authenticated
  using (
    exists (
      select 1 from public.attempts a
      where a.id = attempt_id and a.user_id = auth.uid()
    )
  );

-- ----------------------------------------------------------------------------
-- 8. QUIZ RATINGS, QUESTION REPORTS, USER FOLLOWS
-- ----------------------------------------------------------------------------
create table if not exists public.quiz_ratings (
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  rating smallint not null check (rating between 1 and 5),
  comment text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (quiz_id, user_id)
);

alter table public.quiz_ratings enable row level security;

drop policy if exists "Public can view quiz ratings" on public.quiz_ratings;
create policy "Public can view quiz ratings"
  on public.quiz_ratings
  for select
  using (true);

drop policy if exists "Users can upsert own quiz ratings" on public.quiz_ratings;
create policy "Users can upsert own quiz ratings"
  on public.quiz_ratings
  for insert
  to authenticated
  with check (auth.uid() = user_id);

drop policy if exists "Users can update own quiz ratings" on public.quiz_ratings;
create policy "Users can update own quiz ratings"
  on public.quiz_ratings
  for update
  to authenticated
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete own quiz ratings" on public.quiz_ratings;
create policy "Users can delete own quiz ratings"
  on public.quiz_ratings
  for delete
  to authenticated
  using (auth.uid() = user_id);

create table if not exists public.question_reports (
  id uuid primary key default gen_random_uuid(),
  question_id uuid not null references public.questions(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null default '',
  status text not null default 'open' check (status in ('open', 'resolved')),
  created_at timestamptz not null default now()
);

create index if not exists question_reports_question_idx
  on public.question_reports (question_id, status);

alter table public.question_reports enable row level security;

drop policy if exists "Reporters, quiz authors, and admins can view reports" on public.question_reports;
create policy "Reporters, quiz authors, and admins can view reports"
  on public.question_reports
  for select
  to authenticated
  using (
    auth.uid() = reporter_id
    or public.is_app_admin()
    or exists (
      select 1
      from public.questions qs
      join public.quizzes qz on qz.id = qs.quiz_id
      where qs.id = question_id and qz.author_id = auth.uid()
    )
  );

drop policy if exists "Authenticated users can create question reports" on public.question_reports;
create policy "Authenticated users can create question reports"
  on public.question_reports
  for insert
  to authenticated
  with check (auth.uid() = reporter_id);

drop policy if exists "Quiz authors and admins can update question reports" on public.question_reports;
create policy "Quiz authors and admins can update question reports"
  on public.question_reports
  for update
  to authenticated
  using (
    public.is_app_admin()
    or exists (
      select 1
      from public.questions qs
      join public.quizzes qz on qz.id = qs.quiz_id
      where qs.id = question_id and qz.author_id = auth.uid()
    )
  );

create table if not exists public.user_follows (
  follower_id uuid not null references public.profiles(id) on delete cascade,
  following_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (follower_id, following_id),
  check (follower_id <> following_id)
);

create index if not exists user_follows_following_idx
  on public.user_follows (following_id);

alter table public.user_follows enable row level security;

drop policy if exists "Public can view user follows" on public.user_follows;
create policy "Public can view user follows"
  on public.user_follows
  for select
  using (true);

drop policy if exists "Users can follow others" on public.user_follows;
create policy "Users can follow others"
  on public.user_follows
  for insert
  to authenticated
  with check (auth.uid() = follower_id);

drop policy if exists "Users can unfollow others" on public.user_follows;
create policy "Users can unfollow others"
  on public.user_follows
  for delete
  to authenticated
  using (auth.uid() = follower_id);

-- ----------------------------------------------------------------------------
-- 9. BOOKMARKS, QUIZ DRAFTS, WRONG BANK
-- ----------------------------------------------------------------------------
create table if not exists public.quiz_bookmarks (
  user_id uuid not null references public.profiles(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, quiz_id)
);

create index if not exists idx_quiz_bookmarks_user_created
  on public.quiz_bookmarks (user_id, created_at desc);

alter table public.quiz_bookmarks enable row level security;

drop policy if exists "Users can view their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can view their own quiz bookmarks"
  on public.quiz_bookmarks for select using (auth.uid() = user_id);

drop policy if exists "Users can create their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can create their own quiz bookmarks"
  on public.quiz_bookmarks for insert with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own quiz bookmarks" on public.quiz_bookmarks;
create policy "Users can delete their own quiz bookmarks"
  on public.quiz_bookmarks for delete using (auth.uid() = user_id);

create table if not exists public.question_bookmarks (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (user_id, question_id)
);

create index if not exists idx_question_bookmarks_user_created
  on public.question_bookmarks (user_id, created_at desc);

alter table public.question_bookmarks enable row level security;

drop policy if exists "Users can view own question bookmarks" on public.question_bookmarks;
create policy "Users can view own question bookmarks"
  on public.question_bookmarks for select using (auth.uid() = user_id);

drop policy if exists "Users can insert own question bookmarks" on public.question_bookmarks;
create policy "Users can insert own question bookmarks"
  on public.question_bookmarks for insert with check (auth.uid() = user_id);

drop policy if exists "Users can delete own question bookmarks" on public.question_bookmarks;
create policy "Users can delete own question bookmarks"
  on public.question_bookmarks for delete using (auth.uid() = user_id);

create table if not exists public.quiz_drafts (
  user_id uuid not null references auth.users(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  mode text not null default 'study',
  draft_payload jsonb not null,
  answered_count integer not null default 0,
  total_questions integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, quiz_id)
);

create index if not exists idx_quiz_drafts_user_updated
  on public.quiz_drafts (user_id, updated_at desc);

alter table public.quiz_drafts enable row level security;

drop policy if exists "Users can view own quiz drafts" on public.quiz_drafts;
create policy "Users can view own quiz drafts"
  on public.quiz_drafts for select using (auth.uid() = user_id);

drop policy if exists "Users can insert own quiz drafts" on public.quiz_drafts;
create policy "Users can insert own quiz drafts"
  on public.quiz_drafts for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own quiz drafts" on public.quiz_drafts;
create policy "Users can update own quiz drafts"
  on public.quiz_drafts for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own quiz drafts" on public.quiz_drafts;
create policy "Users can delete own quiz drafts"
  on public.quiz_drafts for delete using (auth.uid() = user_id);

create table if not exists public.wrong_bank (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  quiz_id uuid not null references public.quizzes(id) on delete cascade,
  wrong_count integer not null default 1,
  is_mastered boolean not null default false,
  last_wrong_at timestamptz not null default now(),
  last_practiced_at timestamptz null,
  updated_at timestamptz not null default now(),
  constraint wrong_bank_user_question_unique unique (user_id, question_id)
);

create index if not exists idx_wrong_bank_user_active
  on public.wrong_bank (user_id, is_mastered, last_wrong_at desc);

create index if not exists idx_wrong_bank_user_quiz_active
  on public.wrong_bank (user_id, quiz_id, is_mastered);

alter table public.wrong_bank enable row level security;

drop policy if exists "wrong_bank_select_own" on public.wrong_bank;
create policy "wrong_bank_select_own"
  on public.wrong_bank for select to authenticated using ((select auth.uid()) = user_id);

drop policy if exists "wrong_bank_insert_own" on public.wrong_bank;
create policy "wrong_bank_insert_own"
  on public.wrong_bank for insert to authenticated with check ((select auth.uid()) = user_id);

drop policy if exists "wrong_bank_update_own" on public.wrong_bank;
create policy "wrong_bank_update_own"
  on public.wrong_bank for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists "wrong_bank_delete_own" on public.wrong_bank;
create policy "wrong_bank_delete_own"
  on public.wrong_bank for delete to authenticated using ((select auth.uid()) = user_id);

-- ----------------------------------------------------------------------------
-- 10. NOTIFICATIONS + TRIGGERS
-- ----------------------------------------------------------------------------
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (
    type in ('mutual_attempt', 'new_quiz', 'new_follower', 'friend_ping', 'report_resolved', 'admin_edited')
  ),
  quiz_id uuid references public.quizzes(id) on delete cascade,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, is_read)
  where is_read = false;

create index if not exists idx_notifications_antispam
  on public.notifications (user_id, actor_id, quiz_id, type, created_at desc);

alter table public.notifications enable row level security;

drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications"
  on public.notifications for select using (auth.uid() = user_id);

drop policy if exists "Users can update their own notifications" on public.notifications;
create policy "Users can update their own notifications"
  on public.notifications for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications"
  on public.notifications for delete using (auth.uid() = user_id);

drop policy if exists "Admins can insert admin notifications" on public.notifications;
create policy "Admins can insert admin notifications"
  on public.notifications for insert to authenticated with check (public.is_app_admin());

do $$
begin
  alter publication supabase_realtime add table public.notifications;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

create or replace function public.notify_mutual_followers_on_attempt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz record;
begin
  select id, title, visibility
    into v_quiz
  from public.quizzes
  where id = new.quiz_id;

  if not found or v_quiz.visibility <> 'public' then
    return new;
  end if;

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  select
    f1.follower_id,
    new.user_id,
    'mutual_attempt',
    new.quiz_id,
    jsonb_build_object(
      'quiz_title', v_quiz.title,
      'score', new.score,
      'correct_count', new.correct_count,
      'total_questions', new.total_questions,
      'mode', new.mode
    )
  from public.user_follows f1
  join public.user_follows f2
    on f2.follower_id = new.user_id
   and f2.following_id = f1.follower_id
  where f1.following_id = new.user_id
    and f1.follower_id <> new.user_id
    and not exists (
      select 1
      from public.notifications n
      where n.user_id = f1.follower_id
        and n.actor_id = new.user_id
        and n.quiz_id = new.quiz_id
        and n.type = 'mutual_attempt'
        and n.created_at >= now() - interval '15 minutes'
    );

  return new;
end;
$$;

drop trigger if exists trg_notify_mutual_followers_on_attempt on public.attempts;
create trigger trg_notify_mutual_followers_on_attempt
  after insert on public.attempts
  for each row
  execute function public.notify_mutual_followers_on_attempt();

create or replace function public.notify_followers_on_public_quiz()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.visibility <> 'public' or new.author_id is null then
    return new;
  end if;

  if tg_op = 'UPDATE' and old.visibility = 'public' then
    return new;
  end if;

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  select
    f.follower_id,
    new.author_id,
    'new_quiz',
    new.id,
    jsonb_build_object(
      'quiz_title', new.title,
      'share_code', new.share_code
    )
  from public.user_follows f
  where f.following_id = new.author_id
    and f.follower_id <> new.author_id
    and not exists (
      select 1
      from public.notifications n
      where n.user_id = f.follower_id
        and n.actor_id = new.author_id
        and n.quiz_id = new.id
        and n.type = 'new_quiz'
    );

  return new;
end;
$$;

drop trigger if exists trg_notify_followers_on_public_quiz on public.quizzes;
create trigger trg_notify_followers_on_public_quiz
  after insert or update of visibility on public.quizzes
  for each row
  execute function public.notify_followers_on_public_quiz();

create or replace function public.notify_on_new_follower()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_mutual boolean := false;
begin
  if new.follower_id = new.following_id then
    return new;
  end if;

  if exists (
    select 1
    from public.notifications n
    where n.user_id = new.following_id
      and n.actor_id = new.follower_id
      and n.type = 'new_follower'
      and n.created_at >= now() - interval '15 minutes'
  ) then
    return new;
  end if;

  select exists (
    select 1
    from public.user_follows uf
    where uf.follower_id = new.following_id
      and uf.following_id = new.follower_id
  )
  into v_is_mutual;

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  values (
    new.following_id,
    new.follower_id,
    'new_follower',
    null,
    jsonb_build_object('is_mutual', v_is_mutual)
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_on_new_follower on public.user_follows;
create trigger trg_notify_on_new_follower
  after insert on public.user_follows
  for each row
  execute function public.notify_on_new_follower();

create or replace function public.notify_reporter_on_report_resolved()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz_id uuid := null;
  v_quiz_title text := null;
  v_share_code text := null;
  v_author_id uuid := null;
  v_question_order integer := null;
begin
  if old.status = 'open' and new.status = 'resolved' and new.reporter_id is not null then
    select qz.id, qz.title, qz.share_code, qz.author_id, qs.order_index
    into v_quiz_id, v_quiz_title, v_share_code, v_author_id, v_question_order
    from public.questions qs
    join public.quizzes qz on qz.id = qs.quiz_id
    where qs.id = new.question_id;

    if v_quiz_id is not null and v_author_id is not null and new.reporter_id <> v_author_id then
      insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
      values (
        new.reporter_id,
        v_author_id,
        'report_resolved',
        v_quiz_id,
        jsonb_strip_nulls(
          jsonb_build_object(
            'quiz_title', v_quiz_title,
            'share_code', v_share_code,
            'question_order', v_question_order
          )
        )
      );
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_notify_reporter_on_report_resolved on public.question_reports;
create trigger trg_notify_reporter_on_report_resolved
  after update of status on public.question_reports
  for each row
  execute function public.notify_reporter_on_report_resolved();

-- ----------------------------------------------------------------------------
-- 11. PRESET MESSAGES & FRIEND MESSAGES (DIRECT ON THI)
-- ----------------------------------------------------------------------------
create table if not exists public.preset_messages (
  code smallint primary key,
  label text not null,
  category text not null default 'quiz' check (category in ('quiz', 'quick')),
  is_active boolean not null default true,
  sort_order integer not null default 0
);

alter table public.preset_messages enable row level security;

drop policy if exists "Anyone can read active preset messages" on public.preset_messages;
create policy "Anyone can read active preset messages"
  on public.preset_messages
  for select
  to anon, authenticated
  using (is_active = true);

insert into public.preset_messages (code, label, category, is_active, sort_order)
values
  (1, 'Thách bạn vượt qua điểm số của mình ở đề này!', 'quiz', true, 1),
  (2, 'Đề này hay lắm, vào làm thử xem!', 'quiz', true, 2),
  (3, 'Cùng cày đề này để ôn thi nhé!', 'quiz', true, 3),
  (4, 'Mình vừa làm xong đề này, tới lượt bạn đó!', 'quiz', true, 4),
  (5, 'Đề này hơi khó, thử sức xem bạn được mấy điểm?', 'quiz', true, 5),
  (6, 'Đang rủ bạn vào ôn thi cùng nè!', 'quick', true, 6),
  (7, 'Hôm nay đã giữ chuỗi Streak chưa? Vào làm 1 đề thôi!', 'quick', true, 7),
  (8, 'Chúc bạn ôn thi thật tốt và đạt điểm cao nhé!', 'quick', true, 8)
on conflict (code) do nothing;

create table if not exists public.friend_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  msg_code smallint null references public.preset_messages(code),
  custom_text text null,
  quiz_id uuid null references public.quizzes(id) on delete set null,
  reply_to_id uuid null references public.friend_messages(id) on delete set null,
  reaction text null,
  is_read boolean not null default false,
  created_at timestamptz not null default now(),
  constraint friend_messages_custom_text_len_chk
    check (custom_text is null or char_length(custom_text) <= 400),
  constraint friend_messages_content_chk
    check (msg_code is not null or (custom_text is not null and char_length(btrim(custom_text)) > 0)),
  constraint friend_messages_reaction_len_chk
    check (reaction is null or char_length(reaction) <= 16)
);

create index if not exists friend_messages_pair_created_idx
  on public.friend_messages (sender_id, recipient_id, created_at desc);

create index if not exists friend_messages_recipient_unread_idx
  on public.friend_messages (recipient_id, is_read);

create index if not exists friend_messages_recipient_created_idx
  on public.friend_messages (recipient_id, created_at desc);

create index if not exists friend_messages_sender_created_idx
  on public.friend_messages (sender_id, created_at desc);

create index if not exists friend_messages_reply_to_idx
  on public.friend_messages (reply_to_id)
  where reply_to_id is not null;

alter table public.friend_messages enable row level security;

drop policy if exists "Users can view their own friend messages" on public.friend_messages;
create policy "Users can view their own friend messages"
  on public.friend_messages
  for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "Recipients can update read status and reaction" on public.friend_messages;
create policy "Recipients can update read status and reaction"
  on public.friend_messages
  for update
  to authenticated
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

do $$
begin
  alter publication supabase_realtime add table public.friend_messages;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

-- ----------------------------------------------------------------------------
-- 12. USER AI SETTINGS, DONATIONS, APP REVIEWS, PUSH SUBSCRIPTIONS
-- ----------------------------------------------------------------------------
create table if not exists public.user_ai_settings (
  user_id uuid primary key references auth.users(id) on delete cascade,
  gemini_api_key text not null default '',
  updated_at timestamptz not null default now()
);

alter table public.user_ai_settings enable row level security;

drop policy if exists "Users can view own AI settings" on public.user_ai_settings;
create policy "Users can view own AI settings"
  on public.user_ai_settings for select using (auth.uid() = user_id);

drop policy if exists "Users can insert own AI settings" on public.user_ai_settings;
create policy "Users can insert own AI settings"
  on public.user_ai_settings for insert with check (auth.uid() = user_id);

drop policy if exists "Users can update own AI settings" on public.user_ai_settings;
create policy "Users can update own AI settings"
  on public.user_ai_settings for update using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own AI settings" on public.user_ai_settings;
create policy "Users can delete own AI settings"
  on public.user_ai_settings for delete using (auth.uid() = user_id);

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
    or public.is_app_admin()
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
    or public.is_app_admin()
  );

drop policy if exists "Only admin can update donations" on public.donations;
create policy "Only admin can update donations"
  on public.donations
  for update
  using (public.is_app_admin())
  with check (public.is_app_admin());

drop policy if exists "Only admin can delete donations" on public.donations;
create policy "Only admin can delete donations"
  on public.donations
  for delete
  using (public.is_app_admin());

do $$
begin
  alter publication supabase_realtime add table public.donations;
exception
  when duplicate_object then null;
  when undefined_object then null;
end $$;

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
  on public.app_reviews for select using (true);

drop policy if exists "Authenticated users can insert own review" on public.app_reviews;
create policy "Authenticated users can insert own review"
  on public.app_reviews for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can update own review" on public.app_reviews;
create policy "Authenticated users can update own review"
  on public.app_reviews for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Authenticated users can delete own review" on public.app_reviews;
create policy "Authenticated users can delete own review"
  on public.app_reviews for delete to authenticated using (auth.uid() = user_id);

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  user_agent text null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists push_subscriptions_user_idx
  on public.push_subscriptions (user_id);

alter table public.push_subscriptions enable row level security;

drop policy if exists "Users can view own push subscriptions" on public.push_subscriptions;
create policy "Users can view own push subscriptions"
  on public.push_subscriptions for select to authenticated using (auth.uid() = user_id);

drop policy if exists "Users can insert own push subscriptions" on public.push_subscriptions;
create policy "Users can insert own push subscriptions"
  on public.push_subscriptions for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "Users can update own push subscriptions" on public.push_subscriptions;
create policy "Users can update own push subscriptions"
  on public.push_subscriptions for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "Users can delete own push subscriptions" on public.push_subscriptions;
create policy "Users can delete own push subscriptions"
  on public.push_subscriptions for delete to authenticated using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
-- 13. RPC FUNCTIONS
-- ----------------------------------------------------------------------------
create or replace function public.get_friend_study_stats(target_user_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_viewer uuid := auth.uid();
  v_is_mutual boolean := false;
  v_overview jsonb;
  v_recent10 jsonb;
  v_course_stats jsonb;
begin
  if v_viewer is null or target_user_id is null then
    return jsonb_build_object('allowed', false);
  end if;

  if v_viewer <> target_user_id then
    select (
      exists (
        select 1 from public.user_follows f1
        where f1.follower_id = v_viewer and f1.following_id = target_user_id
      )
      and exists (
        select 1 from public.user_follows f2
        where f2.follower_id = target_user_id and f2.following_id = v_viewer
      )
    )
    into v_is_mutual;

    if not v_is_mutual then
      return jsonb_build_object('allowed', false);
    end if;
  end if;

  select jsonb_build_object(
    'totalAttempts', count(*)::int,
    'examCount', count(*) filter (where a.mode = 'exam')::int,
    'studyCount', count(*) filter (where a.mode = 'study')::int,
    'mistakesCount', count(*) filter (where a.mode = 'mistakes')::int,
    'avgScore', coalesce(round(avg(a.score)::numeric, 2), 0),
    'bestScore', coalesce(round(max(a.score)::numeric, 2), 0),
    'totalCorrect', coalesce(sum(a.correct_count), 0)::int,
    'totalQuestions', coalesce(sum(a.total_questions), 0)::int,
    'accuracyPct', case
      when coalesce(sum(a.total_questions), 0) > 0
      then round((coalesce(sum(a.correct_count), 0)::numeric / sum(a.total_questions)::numeric) * 100)::int
      else 0
    end,
    'totalDurationSec', coalesce(sum(a.duration_seconds), 0)::int
  )
  into v_overview
  from public.attempts a
  where a.user_id = target_user_id;

  select coalesce(jsonb_agg(row_to_json(t)), '[]'::jsonb)
  into v_recent10
  from (
    select sub.id, sub.score, sub.completed_at, sub.title
    from (
      select
        a.id,
        round(a.score::numeric, 2) as score,
        a.completed_at,
        case when q.visibility = 'public' then q.title else 'Đề riêng tư' end as title
      from public.attempts a
      left join public.quizzes q on q.id = a.quiz_id
      where a.user_id = target_user_id
      order by a.completed_at desc
      limit 10
    ) sub
    order by sub.completed_at asc
  ) t;

  select coalesce(jsonb_agg(row_to_json(cs)), '[]'::jsonb)
  into v_course_stats
  from (
    select
      coalesce(c.id::text, 'other') as key,
      coalesce(c.code, 'CHUNG') as code,
      coalesce(c.name, 'Học phần khác') as name,
      count(*)::int as count,
      round(avg(a.score)::numeric, 2)::float8 as avg,
      round(max(a.score)::numeric, 2)::float8 as best,
      case
        when coalesce(sum(a.total_questions), 0) > 0
        then round((coalesce(sum(a.correct_count), 0)::numeric / sum(a.total_questions)::numeric) * 100)::int
        else 0
      end as accuracy
    from public.attempts a
    left join public.quizzes q on q.id = a.quiz_id
    left join public.courses c on c.id = q.course_id
    where a.user_id = target_user_id
    group by coalesce(c.id::text, 'other'), coalesce(c.code, 'CHUNG'), coalesce(c.name, 'Học phần khác')
    order by count(*) desc, avg(a.score) desc
  ) cs;

  return jsonb_build_object(
    'allowed', true,
    'overview', v_overview,
    'recent10', v_recent10,
    'courseStats', v_course_stats
  );
end;
$$;

revoke all on function public.get_friend_study_stats(uuid) from public;
grant execute on function public.get_friend_study_stats(uuid) to authenticated;

drop function if exists public.send_friend_ping(uuid, smallint, uuid, text, uuid);
create or replace function public.send_friend_ping(
  p_target_user_id uuid,
  p_msg_code smallint default null,
  p_quiz_id uuid default null,
  p_custom_text text default null,
  p_reply_to_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_quiz_title text := null;
  v_share_code text := null;
  v_is_following boolean := false;
  v_is_followed_back boolean := false;
  v_target_replied boolean := false;
  v_custom_text text := nullif(btrim(coalesce(p_custom_text, '')), '');
  v_msg_code smallint := null;
  v_preview text := null;
  v_valid_reply_id uuid := null;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để gửi tin nhắn.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Người nhận không hợp lệ.';
  end if;

  if v_custom_text is not null then
    if char_length(v_custom_text) > 400 then
      raise exception 'Tin nhắn tối đa 400 ký tự.';
    end if;
    v_preview := case
      when v_custom_text like '[sticker:%]' then 'Đã gửi một Sticker'
      when char_length(v_custom_text) > 120 then left(v_custom_text, 117) || '...'
      else v_custom_text
    end;
  else
    if p_msg_code is null or not exists (
      select 1 from public.preset_messages pm
      where pm.code = p_msg_code and pm.is_active = true
    ) then
      raise exception 'Nội dung tin nhắn không hợp lệ hoặc câu mẫu đã tạm tắt.';
    end if;
    v_msg_code := p_msg_code;
  end if;

  select exists (
    select 1 from public.user_follows uf1
    where uf1.follower_id = v_uid and uf1.following_id = p_target_user_id
  ) into v_is_following;

  select exists (
    select 1 from public.user_follows uf2
    where uf2.follower_id = p_target_user_id and uf2.following_id = v_uid
  ) into v_is_followed_back;

  select exists (
    select 1 from public.friend_messages fm
    where fm.sender_id = p_target_user_id and fm.recipient_id = v_uid
  ) into v_target_replied;

  if not v_is_following and not v_target_replied then
    raise exception 'Bạn cần theo dõi người này (hoặc trả lời tin nhắn chờ của họ) để nhắn tin.';
  end if;

  if not (v_is_following and v_is_followed_back) and not v_target_replied then
    if exists (
      select 1 from public.friend_messages fm
      where fm.sender_id = v_uid
        and fm.recipient_id = p_target_user_id
        and fm.created_at >= now() - interval '24 hours'
    ) then
      raise exception 'Bạn đã gửi 1 tin nhắn chờ trong 24 giờ qua. Hãy đợi đối phương trả lời hoặc follow lại nhé.';
    end if;
  else
    if exists (
      select 1 from public.friend_messages fm
      where fm.sender_id = v_uid
        and fm.recipient_id = p_target_user_id
        and fm.created_at >= now() - interval '1 second'
    ) then
      raise exception 'Bạn gửi hơi nhanh, đợi một chút rồi gửi tiếp nhé.';
    end if;
  end if;

  if p_reply_to_id is not null then
    select fm.id into v_valid_reply_id
    from public.friend_messages fm
    where fm.id = p_reply_to_id
      and (
        (fm.sender_id = v_uid and fm.recipient_id = p_target_user_id)
        or (fm.sender_id = p_target_user_id and fm.recipient_id = v_uid)
      );
  end if;

  if p_quiz_id is not null then
    select q.title, q.share_code into v_quiz_title, v_share_code
    from public.quizzes q where q.id = p_quiz_id;
  end if;

  insert into public.friend_messages (sender_id, recipient_id, msg_code, quiz_id, custom_text, reply_to_id)
  values (v_uid, p_target_user_id, v_msg_code, p_quiz_id, v_custom_text, v_valid_reply_id);

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  values (
    p_target_user_id,
    v_uid,
    'friend_ping',
    p_quiz_id,
    jsonb_strip_nulls(
      jsonb_build_object(
        'msg_code', v_msg_code,
        'custom_text', v_preview,
        'quiz_title', v_quiz_title,
        'share_code', v_share_code
      )
    )
  );
end;
$$;

grant execute on function public.send_friend_ping(uuid, smallint, uuid, text, uuid) to authenticated;

create or replace function public.format_wrong_answer_label(
  p_is_correct boolean,
  p_question_type text,
  p_short_answer_text text,
  p_selected_indices jsonb,
  p_tf_selected jsonb,
  p_match_answers jsonb,
  p_selected_index integer,
  p_options jsonb
)
returns text
language plpgsql
immutable
as $$
declare
  v_label text := null;
  v_opt_text text := null;
begin
  if coalesce(p_is_correct, false) then
    return null;
  end if;

  if p_question_type = 'short_answer' then
    return nullif(trim(coalesce(p_short_answer_text, '')), '');
  end if;

  if p_question_type = 'multi_select'
     and p_selected_indices is not null
     and jsonb_typeof(p_selected_indices) = 'array'
     and jsonb_array_length(p_selected_indices) > 0 then
    select string_agg(chr(65 + elem::int), ', ' order by elem::int)
    into v_label
    from jsonb_array_elements_text(p_selected_indices) as elem
    where elem ~ '^\d+$' and elem::int >= 0 and elem::int < 26;
    return v_label;
  end if;

  if p_question_type = 'true_false'
     and p_tf_selected is not null
     and jsonb_typeof(p_tf_selected) = 'array'
     and jsonb_array_length(p_tf_selected) > 0 then
    select string_agg(
      chr(97 + (ord - 1)::int) || ':' || case when val = 'true' then 'Đ' when val = 'false' then 'S' else '?' end,
      ' '
      order by ord
    )
    into v_label
    from jsonb_array_elements_text(p_tf_selected) with ordinality as t(val, ord);
    return v_label;
  end if;

  if p_question_type = 'dropdown_match'
     and p_match_answers is not null
     and jsonb_typeof(p_match_answers) = 'object' then
    select string_agg(
      chr(97 + coalesce(nullif(regexp_replace(k, '[^0-9]', '', 'g'), '')::int, 0)) || '→' || v,
      ', '
      order by k
    )
    into v_label
    from jsonb_each_text(p_match_answers) as kv(k, v);
    return v_label;
  end if;

  if p_selected_index is not null and p_selected_index >= 0 and p_selected_index < 26 then
    if p_options is not null and jsonb_typeof(p_options) = 'array' then
      v_opt_text := p_options ->> p_selected_index;
    end if;
    return chr(65 + p_selected_index) ||
      case
        when coalesce(v_opt_text, '') <> '' then '. ' || left(v_opt_text, 60)
        else ''
      end;
  end if;

  return null;
exception
  when others then
    return null;
end;
$$;

create or replace function public.get_quiz_question_error_stats(p_quiz_id uuid)
returns table (
  question_id uuid,
  order_index integer,
  question_type text,
  content text,
  total_attempts bigint,
  wrong_count bigint,
  error_rate numeric,
  most_common_wrong_answer text,
  open_reports_count bigint
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_author_id uuid;
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'Authentication required';
  end if;

  select author_id into v_author_id
  from public.quizzes
  where id = p_quiz_id;

  if not found then
    raise exception 'Quiz not found';
  end if;

  if v_author_id is distinct from v_uid and not public.is_app_admin() then
    raise exception 'Forbidden: only the quiz author or admin can view question error stats';
  end if;

  return query
  with answer_rows as (
    select
      aa.question_id,
      aa.is_correct,
      public.format_wrong_answer_label(
        aa.is_correct,
        q.question_type,
        aa.short_answer_text,
        to_jsonb(aa.selected_indices),
        to_jsonb(aa.tf_selected),
        to_jsonb(aa.match_answers),
        aa.selected_index,
        to_jsonb(q.options)
      ) as wrong_label
    from public.attempt_answers aa
    join public.attempts a on a.id = aa.attempt_id
    join public.questions q on q.id = aa.question_id
    where q.quiz_id = p_quiz_id
      and a.quiz_id = p_quiz_id
      and a.mode <> 'mistakes'
  ),
  wrong_freq as (
    select
      ar.question_id,
      ar.wrong_label,
      count(*) as freq,
      row_number() over (partition by ar.question_id order by count(*) desc, ar.wrong_label asc) as rn
    from answer_rows ar
    where ar.is_correct = false
      and ar.wrong_label is not null
    group by ar.question_id, ar.wrong_label
  ),
  report_counts as (
    select
      qr.question_id,
      count(*) filter (where qr.status = 'open') as open_reports
    from public.question_reports qr
    join public.questions q on q.id = qr.question_id
    where q.quiz_id = p_quiz_id
    group by qr.question_id
  )
  select
    q.id as question_id,
    q.order_index,
    q.question_type,
    q.content,
    count(ar.question_id)::bigint as total_attempts,
    count(ar.question_id) filter (where ar.is_correct = false)::bigint as wrong_count,
    case
      when count(ar.question_id) = 0 then 0::numeric
      else round((count(ar.question_id) filter (where ar.is_correct = false))::numeric * 100.0 / count(ar.question_id), 1)
    end as error_rate,
    wf.wrong_label as most_common_wrong_answer,
    coalesce(rc.open_reports, 0)::bigint as open_reports_count
  from public.questions q
  left join answer_rows ar on ar.question_id = q.id
  left join wrong_freq wf on wf.question_id = q.id and wf.rn = 1
  left join report_counts rc on rc.question_id = q.id
  where q.quiz_id = p_quiz_id
  group by q.id, q.order_index, q.question_type, q.content, wf.wrong_label, rc.open_reports
  order by error_rate desc, wrong_count desc, q.order_index asc;
end;
$$;

grant execute on function public.get_quiz_question_error_stats(uuid) to authenticated;

-- ----------------------------------------------------------------------------
-- 14. STORAGE BUCKETS (omr-scans, question-images)
-- ----------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'omr-scans',
  'omr-scans',
  false,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "omr_scans_select_own" on storage.objects;
create policy "omr_scans_select_own"
  on storage.objects for select to authenticated
  using (bucket_id = 'omr-scans' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "omr_scans_insert_own" on storage.objects;
create policy "omr_scans_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'omr-scans' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "omr_scans_update_own" on storage.objects;
create policy "omr_scans_update_own"
  on storage.objects for update to authenticated
  using (bucket_id = 'omr-scans' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'omr-scans' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "omr_scans_delete_own" on storage.objects;
create policy "omr_scans_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'omr-scans' and (storage.foldername(name))[1] = auth.uid()::text);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'question-images',
  'question-images',
  true,
  2097152,
  array['image/webp', 'image/jpeg', 'image/png']
)
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "question_images_select_public" on storage.objects;
create policy "question_images_select_public"
  on storage.objects for select to public
  using (bucket_id = 'question-images');

drop policy if exists "question_images_insert_own" on storage.objects;
create policy "question_images_insert_own"
  on storage.objects for insert to authenticated
  with check (bucket_id = 'question-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "question_images_update_own" on storage.objects;
create policy "question_images_update_own"
  on storage.objects for update to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'question-images' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "question_images_delete_own" on storage.objects;
create policy "question_images_delete_own"
  on storage.objects for delete to authenticated
  using (bucket_id = 'question-images' and (storage.foldername(name))[1] = auth.uid()::text);

-- ----------------------------------------------------------------------------
-- 15. SEED 54 OFFICIAL HNUE COURSES (EXACT COURSE_CATEGORIES, IDEMPOTENT)
-- ----------------------------------------------------------------------------
insert into public.courses (code, name, category, description, icon, color, is_official, school)
values
  -- Chuyên ngành Hóa học (22)
  ('CHEM251E', 'Nguyên lý Hóa học 1', 'Chuyên ngành Hóa học', 'Cấu tạo nguyên tử, liên kết hóa học, nhiệt động học và động hóa học.', 'Atom', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM252E', 'Nguyên lý Hóa học 2', 'Chuyên ngành Hóa học', 'Cân bằng dung dịch, axit-bazơ, điện hóa học và tính chất các nguyên tố.', 'FlaskConical', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM486E', 'Hoá lý 1', 'Chuyên ngành Hóa học', 'Nhiệt động học hóa học, cân bằng pha và cân bằng hóa học.', 'Flame', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM254E', 'Hóa lý 2 - Động hóa', 'Chuyên ngành Hóa học', 'Động học hình thức, cơ chế phản ứng và xúc tác hóa học.', 'Activity', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM255E', 'Hóa lý 3 - Điện hoá', 'Chuyên ngành Hóa học', 'Dung dịch điện ly, pin điện, thế điện cực và điện phân.', 'Zap', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM388E', 'Hoá lý 4 (Hoá lượng tử)', 'Chuyên ngành Hóa học', 'Cơ học lượng tử ứng dụng trong nguyên tử, phân tử và liên kết hóa học.', 'Sparkles', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM256E', 'Vô cơ 1 - Các nguyên tố nhóm A', 'Chuyên ngành Hóa học', 'Hóa học các nguyên tố khối s và p: tính chất, phản ứng và ứng dụng.', 'Hexagon', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM365E', 'Vô cơ 2 - Các nguyên tố nhóm B', 'Chuyên ngành Hóa học', 'Hóa học kim loại chuyển tiếp, phức chất và hóa học phối trí.', 'Hexagon', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM257E', 'Hữu cơ 1 - Đại cương Hidrocacbon', 'Chuyên ngành Hóa học', 'Cấu trúc phân tử, đồng phân, cơ chế phản ứng và các hidrocacbon.', 'Hexagon', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM366E', 'Hữu cơ 2 - Hợp chất hữu cơ có nhóm chức', 'Chuyên ngành Hóa học', 'Dẫn xuất halogen, ancol, phenol, ete, anđehit, xeton và axit cacboxylic.', 'Beaker', 'orange', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM367E', 'Hữu cơ 3 (Amines, dị vòng,...)', 'Chuyên ngành Hóa học', 'Hợp chất chứa nitơ, dị vòng, cacbohidrat, amino axit và polime.', 'Beaker', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM470E', 'Tổng hợp Hữu cơ', 'Chuyên ngành Hóa học', 'Chiến lược tổng hợp ngược và các phương pháp tổng hợp hữu cơ hiện đại.', 'FlaskConical', 'orange', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM489E', 'Cân bằng Ion trong dung dịch', 'Chuyên ngành Hóa học', 'Cân bằng axit-bazơ, tạo phức, kết tủa và oxi hóa-khử trong dung dịch.', 'Droplets', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM490E', 'Các phương pháp phân tích thể tích', 'Chuyên ngành Hóa học', 'Chuẩn độ axit-bazơ, tạo phức, oxi hóa-khử và kết tủa.', 'TestTube', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM491E', 'Các phương pháp phân tích công cụ', 'Chuyên ngành Hóa học', 'Phân tích quang phổ, điện hóa và sắc ký hiện đại.', 'BarChart3', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM372E', 'Các PP phổ NC cấu trúc hoá học', 'Chuyên ngành Hóa học', 'Phổ UV-Vis, IR, NMR và MS trong xác định cấu trúc phân tử.', 'Waves', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM368E', 'Hóa môi trường', 'Chuyên ngành Hóa học', 'Hóa học khí quyển, thủy quyển, đất và ô nhiễm môi trường.', 'Leaf', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM375E', 'Hóa học xanh', 'Chuyên ngành Hóa học', '12 nguyên tắc hóa học xanh và quy trình sản xuất bền vững.', 'Leaf', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM376E', 'Kỹ thuật xử lý nước', 'Chuyên ngành Hóa học', 'Công nghệ xử lý nước cấp và nước thải bằng phương pháp hóa-lý-sinh.', 'Droplets', 'teal', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM462E2', 'Hóa học sự sống', 'Chuyên ngành Hóa học', 'Cấu trúc và chuyển hóa sinh học của protein, lipid, gluxit và axit nucleic.', 'Dna', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM463E', 'Thực hành Hóa học tính toán', 'Chuyên ngành Hóa học', 'Mô phỏng phân tử và tính toán lượng tử trên máy tính.', 'Cpu', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM464E', 'Hóa học các nguyên tố đất hiếm', 'Chuyên ngành Hóa học', 'Tính chất, phức chất, tách chiết và ứng dụng của nhóm Lantan.', 'Atom', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  -- Nghiệp vụ Sư phạm (12)
  ('PSYC101', 'Tâm lí học giáo dục', 'Nghiệp vụ Sư phạm', 'Đặc điểm tâm lý lứa tuổi, hoạt động học tập và nhân cách học sinh.', 'Brain', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('PSYC102', 'Giáo dục học', 'Nghiệp vụ Sư phạm', 'Những vấn đề chung của giáo dục học, lý luận giáo dục và quản lý lớp học.', 'GraduationCap', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('PSYC104', 'Giao tiếp sư phạm', 'Nghiệp vụ Sư phạm', 'Nguyên tắc, kỹ năng và nghệ thuật giao tiếp trong môi trường giáo dục.', 'MessageCircle', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM201', 'Lý luận dạy học', 'Nghiệp vụ Sư phạm', 'Quá trình dạy học, nguyên tắc, phương pháp và hình thức tổ chức dạy học.', 'BookOpen', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM301', 'Thực hành kỹ năng giáo dục', 'Nghiệp vụ Sư phạm', 'Rèn luyện kỹ năng tổ chức hoạt động trải nghiệm và giáo dục học sinh.', 'Users', 'fuchsia', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM001', 'Rèn luyện NVSP thường xuyên', 'Nghiệp vụ Sư phạm', 'Rèn luyện kỹ năng giảng dạy, viết bảng, thuyết trình và xử lý tình huống.', 'Award', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM004', 'Phát triển chương trình nhà trường', 'Nghiệp vụ Sư phạm', 'Xây dựng và phát triển chương trình giáo dục theo định hướng năng lực.', 'Layers', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM005', 'Đánh giá trong giáo dục', 'Nghiệp vụ Sư phạm', 'Kiểm tra, đánh giá năng lực học sinh, thiết kế ma trận đề và thang đo.', 'ClipboardCheck', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM258E', 'Lý luận và PPDH Hóa học', 'Nghiệp vụ Sư phạm', 'Phương pháp dạy học đặc thù môn Hóa học ở trường phổ thông.', 'FlaskConical', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM362E', 'Xây dựng kế hoạch dạy học môn Hoá học', 'Nghiệp vụ Sư phạm', 'Thiết kế kế hoạch bài dạy (giáo án) theo Chương trình GDPT 2018.', 'FileText', 'fuchsia', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM380E', 'Tổ chức dạy học môn Hoá học', 'Nghiệp vụ Sư phạm', 'Kỹ thuật tổ chức dạy học, thí nghiệm biểu diễn và dạy học dự án.', 'Presentation', 'rose', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('CHEM479E', 'Thực hành dạy học tại trường SP', 'Nghiệp vụ Sư phạm', 'Tập giảng, dự giờ và rèn luyện kỹ năng dạy học môn Hóa học thực tế.', 'GraduationCap', 'pink', true, 'Trường Đại học Sư phạm Hà Nội'),
  -- Lý luận & Môn chung (7)
  ('PHIS105', 'Triết học Mác - Lênin', 'Lý luận & Môn chung', 'Chủ nghĩa duy vật biện chứng và chủ nghĩa duy vật lịch sử.', 'BookOpen', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI104', 'Kinh tế chính trị Mác - Lênin', 'Lý luận & Môn chung', 'Học thuyết giá trị, giá trị thặng dư và kinh tế thị trường định hướng XHCN.', 'Scale', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI106', 'Chủ nghĩa xã hội khoa học', 'Lý luận & Môn chung', 'Sứ mệnh lịch sử giai cấp công nhân, dân chủ XHCN và vấn đề dân tộc, tôn giáo.', 'Landmark', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI202', 'Tư tưởng Hồ Chí Minh', 'Lý luận & Môn chung', 'Hệ thống quan điểm toàn diện về cách mạng Việt Nam, đạo đức và văn hóa.', 'Sparkles', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('POLI204', 'Lịch sử Đảng Cộng sản Việt Nam', 'Lý luận & Môn chung', 'Đường lối lãnh đạo của Đảng qua các thời kỳ cách mạng và đổi mới.', 'ScrollText', 'purple', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('LAW101', 'Pháp luật đại cương', 'Lý luận & Môn chung', 'Kiến thức cơ bản về nhà nước, pháp luật, Hiến pháp, Dân sự, Hình sự và Lao động.', 'Scale', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMM104', 'Nhập môn KHTN và Công nghệ', 'Lý luận & Môn chung', 'Tổng quan khoa học tự nhiên, phương pháp nghiên cứu và ứng dụng công nghệ.', 'Compass', 'violet', true, 'Trường Đại học Sư phạm Hà Nội'),
  -- Toán - Tin & Ngoại ngữ (9)
  ('ENGL101E', 'Tiếng Anh 1', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 1 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL102E', 'Tiếng Anh 2', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 2 chuẩn đầu ra HNUE.', 'Languages', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL103E', 'Tiếng Anh 3', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh cơ bản 3 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL104E', 'Tiếng Anh 4', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh trung cấp 4 chuẩn đầu ra HNUE.', 'Languages', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('ENGL105E', 'Tiếng Anh 5', 'Toán - Tin & Ngoại ngữ', 'Học phần Tiếng Anh trung cấp 5 chuẩn đầu ra HNUE.', 'Languages', 'blue', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH137', 'Thống kê xã hội học', 'Toán - Tin & Ngoại ngữ', 'Xác suất, ước lượng tham số, kiểm định giả thuyết, chi-bình phương và hồi quy.', 'BarChart3', 'sky', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH159', 'Phép tính vi tích phân hàm một biến', 'Toán - Tin & Ngoại ngữ', 'Giới hạn, đạo hàm, vi phân, tích phân và chuỗi số.', 'Sigma', 'cyan', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('MATH160', 'Nhập môn lý thuyết ma trận', 'Toán - Tin & Ngoại ngữ', 'Ma trận, định thức, hệ phương trình tuyến tính, trị riêng và chuỗi Markov.', 'Grid3x3', 'amber', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('COMP106', 'Nhập môn Khoa học máy tính', 'Toán - Tin & Ngoại ngữ', 'Thuật toán, biểu diễn dữ liệu, tư duy lập trình và cơ sở tin học.', 'Code', 'indigo', true, 'Trường Đại học Sư phạm Hà Nội'),
  -- GD Quốc phòng (4)
  ('DEFE105', 'HP1: Đường lối QP và AN của ĐCSVN', 'GD Quốc phòng', 'Đường lối quốc phòng toàn dân và an ninh nhân dân của Đảng.', 'Shield', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE106', 'HP2: Công tác QP và AN', 'GD Quốc phòng', 'Công tác quốc phòng, an ninh trong tình hình mới.', 'ShieldCheck', 'emerald', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE205', 'HP3: Quân sự chung', 'GD Quốc phòng', 'Điều lệnh đội ngũ, bản đồ địa hình quân sự và phòng chống vũ khí.', 'Compass', 'green', true, 'Trường Đại học Sư phạm Hà Nội'),
  ('DEFE206', 'HP4: Kỹ thuật chiến đấu bộ binh và chiến thuật', 'GD Quốc phòng', 'Kỹ thuật bắn súng tiểu liên AK, ném lựu đạn và chiến thuật bộ binh.', 'Target', 'teal', true, 'Trường Đại học Sư phạm Hà Nội')
on conflict (code) do update set
  name = excluded.name,
  category = excluded.category,
  description = excluded.description,
  icon = excluded.icon,
  color = excluded.color,
  is_official = excluded.is_official,
  school = excluded.school;
