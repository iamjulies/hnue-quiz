-- 1. Performance indexes to prevent 57014 statement timeout
create index if not exists attempts_completed_at_desc_idx
  on public.attempts (completed_at desc);

create index if not exists attempts_quiz_mode_completed_idx
  on public.attempts (quiz_id, mode, completed_at desc);

create index if not exists attempt_answers_question_id_idx
  on public.attempt_answers (question_id);

create index if not exists friend_messages_recipient_created_idx
  on public.friend_messages (recipient_id, created_at desc);

create index if not exists friend_messages_sender_created_idx
  on public.friend_messages (sender_id, created_at desc);

-- 2. Extend friend_messages for Reply & Free Emoji Reactions
alter table public.friend_messages
  add column if not exists reply_to_id uuid null references public.friend_messages(id) on delete set null;

create index if not exists friend_messages_reply_to_idx
  on public.friend_messages (reply_to_id)
  where reply_to_id is not null;

-- Drop any existing check constraint on friend_messages.reaction (e.g. old 4-emoji whitelist)
do $$
declare
  v_conname text;
begin
  for v_conname in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'friend_messages'
      and c.contype = 'c'
      and pg_get_constraintdef(c.oid) ilike '%reaction%'
  loop
    execute format('alter table public.friend_messages drop constraint if exists %I', v_conname);
  end loop;
end
$$;

alter table public.friend_messages
  add constraint friend_messages_reaction_len_chk
  check (reaction is null or char_length(reaction) <= 16);

-- 3. Update send_friend_ping RPC to support optional p_reply_to_id
drop function if exists public.send_friend_ping(uuid, smallint, uuid, text);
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
      select 1
      from public.preset_messages pm
      where pm.code = p_msg_code
        and pm.is_active = true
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

  -- Stranger / pending chat anti-spam: max 1 message per 24h until target follows back or replies
  if not (v_is_following and v_is_followed_back) and not v_target_replied then
    if exists (
      select 1
      from public.friend_messages fm
      where fm.sender_id = v_uid
        and fm.recipient_id = p_target_user_id
        and fm.created_at >= now() - interval '24 hours'
    ) then
      raise exception 'Bạn đã gửi 1 tin nhắn chờ trong 24 giờ qua. Hãy đợi đối phương trả lời hoặc follow lại nhé.';
    end if;
  else
    -- Normal chat light anti-spam: 1-second cooldown per (sender, target)
    if exists (
      select 1
      from public.friend_messages fm
      where fm.sender_id = v_uid
        and fm.recipient_id = p_target_user_id
        and fm.created_at >= now() - interval '1 second'
    ) then
      raise exception 'Bạn gửi hơi nhanh, đợi một chút rồi gửi tiếp nhé.';
    end if;
  end if;

  if p_reply_to_id is not null then
    select fm.id
    into v_valid_reply_id
    from public.friend_messages fm
    where fm.id = p_reply_to_id
      and (
        (fm.sender_id = v_uid and fm.recipient_id = p_target_user_id)
        or (fm.sender_id = p_target_user_id and fm.recipient_id = v_uid)
      );
  end if;

  if p_quiz_id is not null then
    select q.title, q.share_code
    into v_quiz_title, v_share_code
    from public.quizzes q
    where q.id = p_quiz_id;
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
