-- Admin notifications whenever a donation record is inserted (pending/paid) or updated to paid

DO $$
BEGIN
  ALTER TABLE public.notifications DROP CONSTRAINT IF EXISTS notifications_type_check;
  ALTER TABLE public.notifications
    ADD CONSTRAINT notifications_type_check
    CHECK (
      type IN (
        'mutual_attempt',
        'new_quiz',
        'new_follower',
        'friend_ping',
        'report_resolved',
        'admin_edited',
        'question_reported',
        'app_review',
        'quiz_rated',
        'collection_order_pending',
        'collection_unlocked',
        'donation_received'
      )
    );
EXCEPTION WHEN OTHERS THEN
  NULL;
END $$;

CREATE OR REPLACE FUNCTION public.notify_admins_on_donation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_admin record;
  v_meta jsonb;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NOT (OLD.status IS DISTINCT FROM NEW.status AND NEW.status = 'paid') THEN
      RETURN NEW;
    END IF;
  END IF;

  v_meta := jsonb_strip_nulls(
    jsonb_build_object(
      'donation_id', NEW.id,
      'donor_name', NEW.donor_name,
      'is_anonymous', NEW.is_anonymous,
      'amount', NEW.amount,
      'transfer_code', NEW.transfer_code,
      'status', NEW.status,
      'package_code', NEW.package_code
    )
  );

  FOR v_admin IN
    SELECT DISTINCT au.id
    FROM auth.users au
    WHERE lower(COALESCE(au.email, '')) IN ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  LOOP
    INSERT INTO public.notifications (user_id, actor_id, type, metadata)
    VALUES (v_admin.id, NEW.user_id, 'donation_received', v_meta);
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_admins_on_donation ON public.donations;
CREATE TRIGGER trg_notify_admins_on_donation
  AFTER INSERT OR UPDATE OF status ON public.donations
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_admins_on_donation();
