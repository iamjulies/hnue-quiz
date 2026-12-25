-- 1. Add soft-edit and soft-recall timestamps to public.friend_messages
alter table public.friend_messages
  add column if not exists edited_at timestamptz null,
  add column if not exists recalled_at timestamptz null;

-- 2. RPC: Soft-recall a message sent by the authenticated sender
create or replace function public.recall_friend_message(p_message_id uuid)
returns public.friend_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.friend_messages;
begin
  if v_uid is null then
    raise exception 'Unauthorized';
  end if;

  update public.friend_messages
  set
    recalled_at = now(),
    custom_text = null,
    quiz_id = null,
    reaction = null
  where id = p_message_id
    and sender_id = v_uid
    and recalled_at is null
  returning * into v_row;

  if not found then
    raise exception 'Message not found or cannot be recalled';
  end if;

  return v_row;
end;
$$;

grant execute on function public.recall_friend_message(uuid) to authenticated;

-- 3. RPC: Edit a plain text message sent by the authenticated sender
create or replace function public.edit_friend_message(p_message_id uuid, p_new_text text)
returns public.friend_messages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_clean text := trim(coalesce(p_new_text, ''));
  v_row public.friend_messages;
begin
  if v_uid is null then
    raise exception 'Unauthorized';
  end if;

  if v_clean = '' then
    raise exception 'Message text cannot be empty';
  end if;

  if char_length(v_clean) > 400 then
    raise exception 'Message text exceeds 400 characters';
  end if;

  update public.friend_messages
  set
    custom_text = v_clean,
    edited_at = now()
  where id = p_message_id
    and sender_id = v_uid
    and recalled_at is null
    and quiz_id is null
    and coalesce(custom_text, '') !~ '^\[sticker:[a-z0-9-]+\]$'
  returning * into v_row;

  if not found then
    raise exception 'Message not found or cannot be edited';
  end if;

  return v_row;
end;
$$;

grant execute on function public.edit_friend_message(uuid, text) to authenticated;
