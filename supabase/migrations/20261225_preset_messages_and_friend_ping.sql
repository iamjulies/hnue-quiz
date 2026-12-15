-- 1. Dynamic dictionary of preset friend ping messages editable in Supabase Table Editor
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

-- Seed 8 default messages (1..5 quiz, 6..8 quick)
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

-- 2. Allow 'friend_ping' notification type
alter table public.notifications
  drop constraint if exists notifications_type_check;

alter table public.notifications
  add constraint notifications_type_check
  check (type in ('mutual_attempt', 'new_quiz', 'new_follower', 'friend_ping'));

-- 3. RPC send_friend_ping validating p_msg_code against active public.preset_messages
create or replace function public.send_friend_ping(
  p_target_user_id uuid,
  p_msg_code smallint,
  p_quiz_id uuid default null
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
  v_is_mutual boolean := false;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để gửi lời nhắc cho bạn bè.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Người nhận không hợp lệ.';
  end if;

  if not exists (
    select 1
    from public.preset_messages pm
    where pm.code = p_msg_code
      and pm.is_active = true
  ) then
    raise exception 'Mã câu thoại (%) không hợp lệ hoặc đã tạm tắt.', p_msg_code;
  end if;

  select (
    exists (
      select 1 from public.user_follows uf1
      where uf1.follower_id = v_uid and uf1.following_id = p_target_user_id
    )
    and exists (
      select 1 from public.user_follows uf2
      where uf2.follower_id = p_target_user_id and uf2.following_id = v_uid
    )
  ) into v_is_mutual;

  if not v_is_mutual then
    raise exception 'Chỉ có thể gửi lời nhắc tới bạn bè theo dõi chéo nhau.';
  end if;

  -- Anti-spam: 1 minute cooldown per (sender, target, quiz)
  if exists (
    select 1
    from public.notifications n
    where n.user_id = p_target_user_id
      and n.actor_id = v_uid
      and n.type = 'friend_ping'
      and coalesce(n.quiz_id, '00000000-0000-0000-0000-000000000000'::uuid)
          = coalesce(p_quiz_id, '00000000-0000-0000-0000-000000000000'::uuid)
      and n.created_at >= now() - interval '1 minute'
  ) then
    raise exception 'Bạn vừa gửi lời nhắc cho người bạn này rồi, hãy đợi 1 phút nhé.';
  end if;

  if p_quiz_id is not null then
    select q.title, q.share_code
    into v_quiz_title, v_share_code
    from public.quizzes q
    where q.id = p_quiz_id;
  end if;

  insert into public.notifications (user_id, actor_id, type, quiz_id, metadata)
  values (
    p_target_user_id,
    v_uid,
    'friend_ping',
    p_quiz_id,
    jsonb_strip_nulls(
      jsonb_build_object(
        'msg_code', p_msg_code,
        'quiz_title', v_quiz_title,
        'share_code', v_share_code
      )
    )
  );
end;
$$;
