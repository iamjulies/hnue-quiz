ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS equipped_badge_id text NULL;
