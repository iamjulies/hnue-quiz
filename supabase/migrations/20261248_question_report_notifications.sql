-- 1. Extend notifications_type_check to allow 'question_reported'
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
      'question_reported'
    )
  );

-- 2. Trigger to notify quiz author and admins when a question is reported
create or replace function public.notify_on_question_report()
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
  v_recipient_id uuid;
begin
  select qz.id, qz.title, qz.share_code, qz.author_id, qs.order_index
  into v_quiz_id, v_quiz_title, v_share_code, v_author_id, v_question_order
  from public.questions qs
  join public.quizzes qz on qz.id = qs.quiz_id
  where qs.id = new.question_id;

  if v_quiz_id is null then
    return new;
  end if;

  for v_recipient_id in
    select distinct uid
    from (
      select v_author_id as uid
      union all
      select au.id as uid
      from auth.users au
      where lower(coalesce(au.email, '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
    ) recipients
    where uid is not null
      and (new.reporter_id is null or uid <> new.reporter_id)
  loop
    insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
    values (
      v_recipient_id,
      new.reporter_id,
      'question_reported',
      v_quiz_id,
      jsonb_strip_nulls(
        jsonb_build_object(
          'quiz_title', v_quiz_title,
          'share_code', v_share_code,
          'question_order', v_question_order,
          'report_reason', nullif(left(trim(coalesce(new.reason, '')), 140), ''),
          'question_id', new.question_id
        )
      )
    );
  end loop;

  return new;
end;
$$;

drop trigger if exists trg_notify_on_question_report on public.question_reports;
create trigger trg_notify_on_question_report
  after insert on public.question_reports
  for each row
  execute function public.notify_on_question_report();
