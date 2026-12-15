-- 1. Two-way friend messages table for Instagram Direct / Messenger style chat
create table if not exists public.friend_messages (
  id uuid primary key default gen_random_uuid(),
  sender_id uuid not null references public.profiles(id) on delete cascade,
  recipient_id uuid not null references public.profiles(id) on delete cascade,
  msg_code smallint not null references public.preset_messages(code),
  quiz_id uuid references public.quizzes(id) on delete set null,
  reaction text null check (reaction is null or reaction in ('❤️', '🔥', '😭', '👏')),
  is_read boolean not null default false,
  created_at timestamptz not null default now()
);

create index if not exists friend_messages_pair_created_idx
  on public.friend_messages (sender_id, recipient_id, created_at desc);

create index if not exists friend_messages_recipient_unread_idx
  on public.friend_messages (recipient_id, is_read);

alter table public.friend_messages enable row level security;

drop policy if exists "Users can view their own friend messages" on public.friend_messages;
create policy "Users can view their own friend messages"
  on public.friend_messages
  for select
  to authenticated
  using (auth.uid() = sender_id or auth.uid() = recipient_id);

drop policy if exists "Recipients can update read status and reaction" on public.friend_messages;
create policy "Recipients can update read status and reaction"
  on public.friend_messages
  for update
  to authenticated
  using (auth.uid() = recipient_id)
  with check (auth.uid() = recipient_id);

-- Enable Supabase Realtime for friend_messages
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'friend_messages'
  ) then
    alter publication supabase_realtime add table public.friend_messages;
  end if;
end $$;

-- 2. Optional IG Notes study status code on profiles
alter table public.profiles
  add column if not exists study_note_code smallint null;

-- 3. Update send_friend_ping RPC to write to both friend_messages and notifications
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

  -- Light anti-spam: 5-second cooldown per (sender, target)
  if exists (
    select 1
    from public.friend_messages fm
    where fm.sender_id = v_uid
      and fm.recipient_id = p_target_user_id
      and fm.created_at >= now() - interval '5 seconds'
  ) then
    raise exception 'Bạn gửi hơi nhanh, đợi vài giây rồi gửi tiếp nhé.';
  end if;

  if p_quiz_id is not null then
    select q.title, q.share_code
    into v_quiz_title, v_share_code
    from public.quizzes q
    where q.id = p_quiz_id;
  end if;

  insert into public.friend_messages (sender_id, recipient_id, msg_code, quiz_id)
  values (v_uid, p_target_user_id, p_msg_code, p_quiz_id);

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
