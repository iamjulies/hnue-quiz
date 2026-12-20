-- 1. Shared SQL helper checking whether current authenticated user is an app Admin
create or replace function public.is_app_admin()
returns boolean
language sql
stable
as $$
  select lower(coalesce(auth.jwt() ->> 'email', '')) in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn');
$$;

-- 1b. Safe helper to format wrong answer label without ever raising 22P02 or type errors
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

-- 2. RPC: get_quiz_question_error_stats(p_quiz_id uuid)
-- Returns aggregated per-question error statistics for quiz author or Admin without exposing learner identities.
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

-- 3. Admin RLS policies for quizzes, questions, study_notes, courses
drop policy if exists "Admins can select all quizzes" on public.quizzes;
create policy "Admins can select all quizzes"
  on public.quizzes
  for select
  to authenticated
  using (public.is_app_admin());

drop policy if exists "Admins can update all quizzes" on public.quizzes;
create policy "Admins can update all quizzes"
  on public.quizzes
  for update
  to authenticated
  using (public.is_app_admin())
  with check (public.is_app_admin());

drop policy if exists "Admins can delete all quizzes" on public.quizzes;
create policy "Admins can delete all quizzes"
  on public.quizzes
  for delete
  to authenticated
  using (public.is_app_admin());

drop policy if exists "Admins can select all questions" on public.questions;
create policy "Admins can select all questions"
  on public.questions
  for select
  to authenticated
  using (public.is_app_admin());

drop policy if exists "Admins can insert all questions" on public.questions;
create policy "Admins can insert all questions"
  on public.questions
  for insert
  to authenticated
  with check (public.is_app_admin());

drop policy if exists "Admins can update all questions" on public.questions;
create policy "Admins can update all questions"
  on public.questions
  for update
  to authenticated
  using (public.is_app_admin())
  with check (public.is_app_admin());

drop policy if exists "Admins can delete all questions" on public.questions;
create policy "Admins can delete all questions"
  on public.questions
  for delete
  to authenticated
  using (public.is_app_admin());

drop policy if exists "Admins can update all study notes" on public.study_notes;
create policy "Admins can update all study notes"
  on public.study_notes
  for update
  to authenticated
  using (public.is_app_admin())
  with check (public.is_app_admin());

drop policy if exists "Admins can delete all study notes" on public.study_notes;
create policy "Admins can delete all study notes"
  on public.study_notes
  for delete
  to authenticated
  using (public.is_app_admin());

drop policy if exists "Admins can update all courses" on public.courses;
create policy "Admins can update all courses"
  on public.courses
  for update
  to authenticated
  using (public.is_app_admin())
  with check (public.is_app_admin());

drop policy if exists "Admins can delete all courses" on public.courses;
create policy "Admins can delete all courses"
  on public.courses
  for delete
  to authenticated
  using (public.is_app_admin());

-- 4. Notifications: allow 'admin_edited' type and Admin insert policy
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
      'admin_edited'
    )
  );

drop policy if exists "Admins can insert admin edit notifications" on public.notifications;
create policy "Admins can insert admin edit notifications"
  on public.notifications
  for insert
  to authenticated
  with check (
    public.is_app_admin()
    and actor_id = auth.uid()
    and user_id <> auth.uid()
    and type = 'admin_edited'
  );
