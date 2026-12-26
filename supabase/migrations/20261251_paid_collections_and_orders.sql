-- Paid Quiz Collections, VietQR Orders, Unlocks & RLS Protection
-- 1. Extend public.quiz_collections with price_vnd & preview_quiz_count
ALTER TABLE public.quiz_collections
  ADD COLUMN IF NOT EXISTS price_vnd integer NOT NULL DEFAULT 0 CHECK (price_vnd >= 0),
  ADD COLUMN IF NOT EXISTS preview_quiz_count integer NOT NULL DEFAULT 1 CHECK (preview_quiz_count >= 0);

-- 2. Create public.collection_orders
CREATE TABLE IF NOT EXISTS public.collection_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  collection_id uuid NOT NULL REFERENCES public.quiz_collections(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_code text NOT NULL UNIQUE,
  amount_vnd integer NOT NULL CHECK (amount_vnd > 0),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'paid', 'cancelled')),
  buyer_confirmed_at timestamptz NULL,
  activated_by uuid NULL REFERENCES auth.users(id) ON DELETE SET NULL,
  activated_at timestamptz NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_collection_orders_user_status
  ON public.collection_orders (user_id, status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_orders_status_created
  ON public.collection_orders (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_collection_orders_collection
  ON public.collection_orders (collection_id, status);

-- 3. Create public.collection_unlocks
CREATE TABLE IF NOT EXISTS public.collection_unlocks (
  collection_id uuid NOT NULL REFERENCES public.quiz_collections(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  order_id uuid NULL REFERENCES public.collection_orders(id) ON DELETE SET NULL,
  unlocked_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (collection_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_collection_unlocks_user
  ON public.collection_unlocks (user_id, unlocked_at DESC);

-- 4. RLS for collection_orders & collection_unlocks
ALTER TABLE public.collection_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.collection_unlocks ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Users read own collection orders or admin reads all" ON public.collection_orders;
CREATE POLICY "Users read own collection orders or admin reads all"
  ON public.collection_orders
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

DROP POLICY IF EXISTS "Users can create own pending collection orders at collection price" ON public.collection_orders;
CREATE POLICY "Users can create own pending collection orders at collection price"
  ON public.collection_orders
  FOR INSERT
  TO authenticated
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND buyer_confirmed_at IS NULL
    AND activated_by IS NULL
    AND activated_at IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.quiz_collections c
      WHERE c.id = collection_id
        AND c.visibility = 'public'
        AND c.price_vnd > 0
        AND c.price_vnd = amount_vnd
    )
  );

DROP POLICY IF EXISTS "Users can confirm transfer on own pending orders" ON public.collection_orders;
CREATE POLICY "Users can confirm transfer on own pending orders"
  ON public.collection_orders
  FOR UPDATE
  TO authenticated
  USING (user_id = auth.uid() AND status = 'pending')
  WITH CHECK (
    user_id = auth.uid()
    AND status = 'pending'
    AND activated_by IS NULL
    AND activated_at IS NULL
  );

DROP POLICY IF EXISTS "Admins can manage all collection orders" ON public.collection_orders;
CREATE POLICY "Admins can manage all collection orders"
  ON public.collection_orders
  FOR ALL
  TO authenticated
  USING (public.is_app_admin())
  WITH CHECK (public.is_app_admin());

-- Prevent non-admin users from altering amount_vnd, order_code, collection_id, or user_id on pending order update
CREATE OR REPLACE FUNCTION public.guard_collection_order_update()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    IF OLD.status <> 'pending' OR NEW.status <> 'pending' THEN
      RAISE EXCEPTION 'Only admin can change order status';
    END IF;
    IF NEW.collection_id IS DISTINCT FROM OLD.collection_id
       OR NEW.user_id IS DISTINCT FROM OLD.user_id
       OR NEW.order_code IS DISTINCT FROM OLD.order_code
       OR NEW.amount_vnd IS DISTINCT FROM OLD.amount_vnd
       OR NEW.activated_by IS NOT NULL
       OR NEW.activated_at IS NOT NULL THEN
      RAISE EXCEPTION 'Cannot modify locked order fields';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_collection_order_update ON public.collection_orders;
CREATE TRIGGER trg_guard_collection_order_update
  BEFORE UPDATE ON public.collection_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_collection_order_update();

DROP POLICY IF EXISTS "Users read own collection unlocks or admin reads all" ON public.collection_unlocks;
CREATE POLICY "Users read own collection unlocks or admin reads all"
  ON public.collection_unlocks
  FOR SELECT
  TO authenticated
  USING (user_id = auth.uid() OR public.is_app_admin());

DROP POLICY IF EXISTS "Admins can insert collection unlocks" ON public.collection_unlocks;
CREATE POLICY "Admins can insert collection unlocks"
  ON public.collection_unlocks
  FOR INSERT
  TO authenticated
  WITH CHECK (public.is_app_admin());

DROP POLICY IF EXISTS "Admins can delete collection unlocks" ON public.collection_unlocks;
CREATE POLICY "Admins can delete collection unlocks"
  ON public.collection_unlocks
  FOR DELETE
  TO authenticated
  USING (public.is_app_admin());

GRANT SELECT, INSERT, UPDATE ON public.collection_orders TO authenticated;
GRANT SELECT, INSERT, DELETE ON public.collection_unlocks TO authenticated;

-- 5. Paid collection helpers & RLS protection for quizzes & questions
CREATE OR REPLACE FUNCTION public.user_has_unlocked_quiz(p_quiz_id uuid, p_user_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT CASE
    WHEN p_user_id IS NULL THEN false
    ELSE EXISTS (
      SELECT 1
      FROM public.quiz_collection_items qci
      JOIN public.collection_unlocks cu
        ON cu.collection_id = qci.collection_id
      WHERE qci.quiz_id = p_quiz_id
        AND cu.user_id = p_user_id
    )
  END;
$$;

CREATE OR REPLACE FUNCTION public.is_quiz_paid_locked(p_quiz_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT
        qci.quiz_id,
        c.price_vnd,
        c.preview_quiz_count,
        (ROW_NUMBER() OVER (
          PARTITION BY qci.collection_id
          ORDER BY qci.sort_order ASC, qci.added_at ASC
        ) - 1) AS zero_idx
      FROM public.quiz_collection_items qci
      JOIN public.quiz_collections c
        ON c.id = qci.collection_id
      WHERE c.price_vnd > 0
        AND c.visibility = 'public'
    ) ranked
    WHERE ranked.quiz_id = p_quiz_id
      AND ranked.zero_idx >= ranked.preview_quiz_count
  );
$$;

CREATE OR REPLACE FUNCTION public.is_quiz_free_preview(p_quiz_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM (
      SELECT
        qci.quiz_id,
        c.preview_quiz_count,
        (ROW_NUMBER() OVER (
          PARTITION BY qci.collection_id
          ORDER BY qci.sort_order ASC, qci.added_at ASC
        ) - 1) AS zero_idx
      FROM public.quiz_collection_items qci
      JOIN public.quiz_collections c
        ON c.id = qci.collection_id
      WHERE c.visibility = 'public'
    ) ranked
    WHERE ranked.quiz_id = p_quiz_id
      AND ranked.zero_idx < ranked.preview_quiz_count
  );
$$;

CREATE OR REPLACE FUNCTION public.is_quiz_in_public_collection(p_quiz_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.quiz_collection_items qci
    JOIN public.quiz_collections c
      ON c.id = qci.collection_id
    WHERE qci.quiz_id = p_quiz_id
      AND c.visibility = 'public'
  );
$$;

-- Update quizzes SELECT policy: buyers who unlocked a collection can view quizzes in it;
-- quizzes inside public collections also expose metadata so locked cards render cleanly.
DROP POLICY IF EXISTS "Public can view public and unlisted quizzes" ON public.quizzes;
CREATE POLICY "Public can view public and unlisted quizzes"
  ON public.quizzes
  FOR SELECT
  USING (
    visibility IN ('public', 'unlisted')
    OR (auth.uid() IS NOT NULL AND auth.uid() = author_id)
    OR public.is_app_admin()
    OR (auth.uid() IS NOT NULL AND public.user_has_unlocked_quiz(id, auth.uid()))
    OR public.is_quiz_in_public_collection(id)
  );

-- Update questions SELECT policy: strictly block paid locked questions unless unlocked/author/admin
DROP POLICY IF EXISTS "Public can view questions of accessible quizzes" ON public.questions;
CREATE POLICY "Public can view questions of accessible quizzes"
  ON public.questions
  FOR SELECT
  USING (
    public.is_app_admin()
    OR EXISTS (
      SELECT 1
      FROM public.quizzes q
      WHERE q.id = quiz_id
        AND (
          (auth.uid() IS NOT NULL AND q.author_id = auth.uid())
          OR (
            (
              q.visibility IN ('public', 'unlisted')
              OR public.is_quiz_free_preview(q.id)
              OR (auth.uid() IS NOT NULL AND public.user_has_unlocked_quiz(q.id, auth.uid()))
            )
            AND (
              NOT public.is_quiz_paid_locked(q.id)
              OR (auth.uid() IS NOT NULL AND public.user_has_unlocked_quiz(q.id, auth.uid()))
            )
          )
        )
    )
  );

-- Protect quiz_collections price/preview columns from non-admin modification
CREATE OR REPLACE FUNCTION public.guard_quiz_collection_pricing()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    IF TG_OP = 'INSERT' THEN
      NEW.price_vnd := 0;
      NEW.preview_quiz_count := 1;
    ELSE
      NEW.price_vnd := OLD.price_vnd;
      NEW.preview_quiz_count := OLD.preview_quiz_count;
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_quiz_collection_pricing ON public.quiz_collections;
CREATE TRIGGER trg_guard_quiz_collection_pricing
  BEFORE INSERT OR UPDATE ON public.quiz_collections
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_quiz_collection_pricing();

-- 6. Extend notifications for collection orders & unlocks
ALTER TABLE public.notifications
  DROP CONSTRAINT IF EXISTS notifications_type_check;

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
      'collection_unlocked'
    )
  );

-- Trigger: Notify Admins when a buyer confirms transfer on a pending order
CREATE OR REPLACE FUNCTION public.notify_on_collection_order_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_col_title text := null;
  v_admin_id uuid;
BEGIN
  IF NEW.status <> 'pending' OR NEW.buyer_confirmed_at IS NULL THEN
    RETURN NEW;
  END IF;
  IF OLD.buyer_confirmed_at IS NOT NULL AND OLD.buyer_confirmed_at = NEW.buyer_confirmed_at THEN
    RETURN NEW;
  END IF;

  SELECT c.title INTO v_col_title
  FROM public.quiz_collections c
  WHERE c.id = NEW.collection_id;

  FOR v_admin_id IN
    SELECT DISTINCT au.id
    FROM auth.users au
    WHERE lower(coalesce(au.email, '')) IN ('duwchao@gmail.com', 'stu765211004@hnue.edu.vn')
  LOOP
    INSERT INTO public.notifications (user_id, actor_id, type, quiz_id, metadata)
    VALUES (
      v_admin_id,
      NEW.user_id,
      'collection_order_pending',
      null,
      jsonb_strip_nulls(
        jsonb_build_object(
          'order_id', NEW.id,
          'order_code', NEW.order_code,
          'amount_vnd', NEW.amount_vnd,
          'collection_id', NEW.collection_id,
          'collection_title', coalesce(v_col_title, 'Tuyển tập bộ đề')
        )
      )
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_collection_order_confirmed ON public.collection_orders;
CREATE TRIGGER trg_notify_on_collection_order_confirmed
  AFTER UPDATE OF buyer_confirmed_at ON public.collection_orders
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_collection_order_confirmed();

-- Trigger: Notify buyer when a collection is unlocked for them
CREATE OR REPLACE FUNCTION public.notify_on_collection_unlock()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_col_title text := null;
BEGIN
  SELECT c.title INTO v_col_title
  FROM public.quiz_collections c
  WHERE c.id = NEW.collection_id;

  INSERT INTO public.notifications (user_id, actor_id, type, quiz_id, metadata)
  VALUES (
    NEW.user_id,
    null,
    'collection_unlocked',
    null,
    jsonb_strip_nulls(
      jsonb_build_object(
        'collection_id', NEW.collection_id,
        'collection_title', coalesce(v_col_title, 'Tuyển tập bộ đề'),
        'order_id', NEW.order_id
      )
    )
  );

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_notify_on_collection_unlock ON public.collection_unlocks;
CREATE TRIGGER trg_notify_on_collection_unlock
  AFTER INSERT ON public.collection_unlocks
  FOR EACH ROW
  EXECUTE FUNCTION public.notify_on_collection_unlock();

-- 7. Admin RPCs for Orders & Manual Unlocks (supports email lookup safely)
CREATE OR REPLACE FUNCTION public.admin_list_collection_orders()
RETURNS TABLE (
  id uuid,
  collection_id uuid,
  collection_title text,
  collection_price_vnd integer,
  user_id uuid,
  buyer_name text,
  buyer_email text,
  buyer_class text,
  buyer_avatar_url text,
  order_code text,
  amount_vnd integer,
  status text,
  buyer_confirmed_at timestamptz,
  activated_by uuid,
  activated_at timestamptz,
  created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Forbidden: Admin access required';
  END IF;

  RETURN QUERY
  SELECT
    o.id,
    o.collection_id,
    c.title AS collection_title,
    c.price_vnd AS collection_price_vnd,
    o.user_id,
    coalesce(nullif(trim(p.full_name), ''), split_part(coalesce(au.email, ''), '@', 1), 'Thành viên') AS buyer_name,
    coalesce(au.email, '')::text AS buyer_email,
    coalesce(p.student_class, '') AS buyer_class,
    coalesce(p.avatar_url, '') AS buyer_avatar_url,
    o.order_code,
    o.amount_vnd,
    o.status,
    o.buyer_confirmed_at,
    o.activated_by,
    o.activated_at,
    o.created_at
  FROM public.collection_orders o
  JOIN public.quiz_collections c ON c.id = o.collection_id
  LEFT JOIN public.profiles p ON p.id = o.user_id
  LEFT JOIN auth.users au ON au.id = o.user_id
  ORDER BY
    CASE WHEN o.status = 'pending' THEN 0 WHEN o.status = 'paid' THEN 1 ELSE 2 END,
    o.buyer_confirmed_at DESC NULLS LAST,
    o.created_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_list_collection_unlocks()
RETURNS TABLE (
  collection_id uuid,
  collection_title text,
  user_id uuid,
  buyer_name text,
  buyer_email text,
  order_id uuid,
  unlocked_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Forbidden: Admin access required';
  END IF;

  RETURN QUERY
  SELECT
    u.collection_id,
    c.title AS collection_title,
    u.user_id,
    coalesce(nullif(trim(p.full_name), ''), split_part(coalesce(au.email, ''), '@', 1), 'Thành viên') AS buyer_name,
    coalesce(au.email, '')::text AS buyer_email,
    u.order_id,
    u.unlocked_at
  FROM public.collection_unlocks u
  JOIN public.quiz_collections c ON c.id = u.collection_id
  LEFT JOIN public.profiles p ON p.id = u.user_id
  LEFT JOIN auth.users au ON au.id = u.user_id
  ORDER BY u.unlocked_at DESC;
END;
$$;

CREATE OR REPLACE FUNCTION public.admin_grant_collection_unlock(
  p_email text,
  p_collection_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_user_id uuid;
  v_email text;
  v_full_name text;
  v_already boolean;
BEGIN
  IF NOT public.is_app_admin() THEN
    RAISE EXCEPTION 'Forbidden: Admin access required';
  END IF;

  SELECT au.id, au.email
  INTO v_user_id, v_email
  FROM auth.users au
  WHERE lower(trim(coalesce(au.email, ''))) = lower(trim(coalesce(p_email, '')))
  LIMIT 1;

  IF v_user_id IS NULL THEN
    RAISE EXCEPTION 'Không tìm thấy tài khoản nào với email: %', trim(coalesce(p_email, ''));
  END IF;

  SELECT EXISTS (
    SELECT 1
    FROM public.collection_unlocks
    WHERE collection_id = p_collection_id
      AND user_id = v_user_id
  ) INTO v_already;

  INSERT INTO public.collection_unlocks (collection_id, user_id, order_id, unlocked_at)
  VALUES (p_collection_id, v_user_id, null, now())
  ON CONFLICT (collection_id, user_id) DO NOTHING;

  SELECT p.full_name INTO v_full_name
  FROM public.profiles p
  WHERE p.id = v_user_id;

  RETURN jsonb_build_object(
    'ok', true,
    'user_id', v_user_id,
    'buyer_email', v_email,
    'buyer_name', coalesce(nullif(trim(v_full_name), ''), v_email),
    'already_unlocked', v_already
  );
END;
$$;

GRANT EXECUTE ON FUNCTION public.admin_list_collection_orders() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_list_collection_unlocks() TO authenticated;
GRANT EXECUTE ON FUNCTION public.admin_grant_collection_unlock(text, uuid) TO authenticated;
