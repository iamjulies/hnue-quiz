-- Create public.notifications table with RLS and triggers for mutual attempts & new public quizzes
create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  actor_id uuid references public.profiles(id) on delete set null,
  type text not null check (type in ('mutual_attempt', 'new_quiz')),
  quiz_id uuid references public.quizzes(id) on delete cascade,
  metadata jsonb not null default '{}'::jsonb,
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.notifications enable row level security;

drop policy if exists "Users can view their own notifications" on public.notifications;
create policy "Users can view their own notifications"
  on public.notifications
  for select
  using (auth.uid() = user_id);

drop policy if exists "Users can update their own notifications" on public.notifications;
create policy "Users can update their own notifications"
  on public.notifications
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists "Users can delete their own notifications" on public.notifications;
create policy "Users can delete their own notifications"
  on public.notifications
  for delete
  using (auth.uid() = user_id);

create index if not exists idx_notifications_user_created
  on public.notifications (user_id, created_at desc);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, is_read)
  where is_read = false;

create index if not exists idx_notifications_antispam
  on public.notifications (user_id, actor_id, quiz_id, type, created_at desc);

-- Trigger (a): Notify mutual followers when a user completes a public quiz attempt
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

-- Trigger (b): Notify followers when an author publishes a public quiz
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
