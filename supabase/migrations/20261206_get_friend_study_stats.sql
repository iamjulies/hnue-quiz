-- RPC to return study statistics for mutual followers only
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
        select 1
        from public.user_follows f1
        where f1.follower_id = v_viewer
          and f1.following_id = target_user_id
      )
      and exists (
        select 1
        from public.user_follows f2
        where f2.follower_id = target_user_id
          and f2.following_id = v_viewer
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
    select
      sub.id,
      sub.score,
      sub.completed_at,
      sub.title
    from (
      select
        a.id,
        round(a.score::numeric, 2) as score,
        a.completed_at,
        case
          when q.visibility = 'public' then q.title
          else 'Đề riêng tư'
        end as title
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
