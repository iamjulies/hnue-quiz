-- Allow free-text messages (custom_text <= 400 chars) in friend_messages alongside preset msg_code
alter table public.friend_messages
  add column if not exists custom_text text null;

alter table public.friend_messages
  alter column msg_code drop not null;

alter table public.friend_messages
  drop constraint if exists friend_messages_custom_text_len_chk;

alter table public.friend_messages
  add constraint friend_messages_custom_text_len_chk
  check (custom_text is null or char_length(custom_text) <= 400);

alter table public.friend_messages
  drop constraint if exists friend_messages_content_chk;

alter table public.friend_messages
  add constraint friend_messages_content_chk
  check (
    msg_code is not null
    or (custom_text is not null and char_length(btrim(custom_text)) > 0)
  );

-- Drop old 3-arg signature to prevent overload ambiguity
drop function if exists public.send_friend_ping(uuid, smallint, uuid);

create or replace function public.send_friend_ping(
  p_target_user_id uuid,
  p_msg_code smallint default null,
  p_quiz_id uuid default null,
  p_custom_text text default null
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
  v_custom_text text := nullif(btrim(coalesce(p_custom_text, '')), '');
  v_msg_code smallint := null;
  v_preview text := null;
begin
  if v_uid is null then
    raise exception 'Bạn cần đăng nhập để gửi tin nhắn cho bạn bè.';
  end if;

  if p_target_user_id is null or p_target_user_id = v_uid then
    raise exception 'Người nhận không hợp lệ.';
  end if;

  if v_custom_text is not null then
    if char_length(v_custom_text) > 400 then
      raise exception 'Tin nhắn tối đa 400 ký tự.';
    end if;
    v_preview := case
      when char_length(v_custom_text) > 120 then left(v_custom_text, 117) || '...'
      else v_custom_text
    end;
  else
    if p_msg_code is null or not exists (
      select 1
      from public.preset_messages pm
      where pm.code = p_msg_code
        and pm.is_active = true
    ) then
      raise exception 'Nội dung tin nhắn không hợp lệ hoặc câu mẫu đã tạm tắt.';
    end if;
    v_msg_code := p_msg_code;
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
    raise exception 'Chỉ có thể nhắn tin với bạn bè theo dõi chéo nhau.';
  end if;

  -- Light anti-spam: 1-second cooldown per (sender, target)
  if exists (
    select 1
    from public.friend_messages fm
    where fm.sender_id = v_uid
      and fm.recipient_id = p_target_user_id
      and fm.created_at >= now() - interval '1 second'
  ) then
    raise exception 'Bạn gửi hơi nhanh, đợi một chút rồi gửi tiếp nhé.';
  end if;

  if p_quiz_id is not null then
    select q.title, q.share_code
    into v_quiz_title, v_share_code
    from public.quizzes q
    where q.id = p_quiz_id;
  end if;

  insert into public.friend_messages (sender_id, recipient_id, msg_code, quiz_id, custom_text)
  values (v_uid, p_target_user_id, v_msg_code, p_quiz_id, v_custom_text);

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
