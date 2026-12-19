-- 1. Extend notifications_type_check to allow 'report_resolved'
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in ('mutual_attempt', 'new_quiz', 'new_follower', 'friend_ping', 'report_resolved'));

-- 2. Trigger to notify reporter when author resolves a question report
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

-- 3. Add social_links jsonb column on profiles
alter table public.profiles
  add column if not exists social_links jsonb not null default '{}'::jsonb;
