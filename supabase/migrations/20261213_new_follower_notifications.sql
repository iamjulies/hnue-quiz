-- Allow 'new_follower' notification type and trigger notification on public.user_follows insert
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

ALTER TABLE public.notifications
  ADD CONSTRAINT notifications_type_check
  CHECK (type IN ('mutual_attempt', 'new_quiz', 'new_follower'));

CREATE OR REPLACE FUNCTION public.notify_on_new_follower()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_is_mutual boolean := false;
BEGIN
  IF NEW.follower_id = NEW.following_id THEN
    RETURN NEW;
  END IF;

  -- Anti-spam: skip duplicate follow notifications from the same actor within 15 minutes
  IF EXISTS (
    SELECT 1
    FROM public.notifications n
    WHERE n.user_id = NEW.following_id
      AND n.actor_id = NEW.follower_id
      AND n.type = 'new_follower'
      AND n.created_at >= now() - interval '15 minutes'
  ) THEN
    RETURN NEW;
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.user_follows uf
    WHERE uf.follower_id = NEW.following_id
      AND uf.following_id = NEW.follower_id
  )
  INTO v_is_mutual;

  INSERT INTO public.notifications (user_id, actor_id, type, quiz_id, metadata)
  VALUES (
    NEW.following_id,
    NEW.follower_id,
    'new_follower',
    NULL,
    jsonb_build_object('is_mutual', v_is_mutual)
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_new_follower ON public.user_follows;
CREATE TRIGGER trg_notify_on_new_follower
  AFTER INSERT ON public.user_follows
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_new_follower();
