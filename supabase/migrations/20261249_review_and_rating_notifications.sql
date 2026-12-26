-- 1. Extend notifications_type_check to allow 'app_review' and 'quiz_rated'
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (
    type in (
      'mutual_attempt',
      'new_quiz',
      'new_follower',
      'friend_ping',
      'report_resolved',
      'admin_edited',
      'question_reported',
      'app_review',
      'quiz_rated'
    )
  );

-- 2. Trigger to notify Admins when a user submits or updates an app review
create or replace function public.notify_on_app_review()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_recipient_id uuid;
begin
  if tg_op = 'UPDATE'
     and old.rating = new.rating
     and trim(coalesce(old.comment, '')) = trim(coalesce(new.comment, '')) then
    return new;
  end if;

  for v_recipient_id in
    select distinct au.id
    from auth.users au
    where lower(coalesce(au.email, '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
      and au.id <> new.user_id
  loop
    insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
    values (
      v_recipient_id,
      new.user_id,
      'app_review',
      null,
      jsonb_strip_nulls(
        jsonb_build_object(
          'rating', new.rating,
          'comment', nullif(left(trim(coalesce(new.comment, '')), 140), ''),
          'is_update', (tg_op = 'UPDATE')
        )
      )
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_app_review on public.app_reviews;
create trigger trg_notify_on_app_review
  after insert or update on public.app_reviews
  for each row
  execute function public.notify_on_app_review();

-- 3. Trigger to notify quiz author when a user rates or updates a rating on their quiz
create or replace function public.notify_on_quiz_rating()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_quiz_title text := null;
  v_share_code text := null;
  v_author_id uuid := null;
begin
  if tg_op = 'UPDATE'
     and old.rating = new.rating
     and trim(coalesce(old.comment, '')) = trim(coalesce(new.comment, '')) then
    return new;
  end if;

  select q.title, q.share_code, q.author_id
  into v_quiz_title, v_share_code, v_author_id
  from public.quizzes q
  where q.id = new.quiz_id;

  if v_author_id is null or v_author_id = new.user_id then
    return new;
  end if;

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  values (
    v_author_id,
    new.user_id,
    'quiz_rated',
    new.quiz_id,
    jsonb_strip_nulls(
      jsonb_build_object(
        'quiz_title', v_quiz_title,
        'share_code', v_share_code,
        'rating', new.rating,
        'comment', nullif(left(trim(coalesce(new.comment, '')), 140), ''),
        'is_update', (tg_op = 'UPDATE')
      )
    )
  );

  return new;
end;
$$;

drop trigger if exists trg_notify_on_quiz_rating on public.quiz_ratings;
create trigger trg_notify_on_quiz_rating
  after insert or update on public.quiz_ratings
  for each row
  execute function public.notify_on_quiz_rating();
