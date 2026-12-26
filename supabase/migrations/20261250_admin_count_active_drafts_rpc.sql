-- RPC for Admin Metrics: count active quiz drafts in the last 30 minutes
-- Bypasses per-user RLS on quiz_drafts safely by checking Admin email and returning only an integer count.

create or replace function public.count_active_quiz_drafts()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  caller_email text;
  draft_count integer;
begin
  select lower(coalesce(au.email, ''))
    into caller_email
    from auth.users au
   where au.id = auth.uid();

  if caller_email not in ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn') then
    raise exception 'Permission denied: admin only';
  end if;

  select count(distinct user_id)::integer
    into draft_count
    from public.quiz_drafts
   where updated_at >= now() - interval '30 minutes';

  return coalesce(draft_count, 0);
end;
$$;

revoke all on function public.count_active_quiz_drafts() from public;
grant execute on function public.count_active_quiz_drafts() to authenticated;
