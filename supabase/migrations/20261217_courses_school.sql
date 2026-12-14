ALTER TABLE public.courses
  ADD COLUMN IF NOT EXISTS school text DEFAULT 'Trường Đại học Sư phạm Hà Nội';

UPDATE public.courses
  SET school = 'Trường Đại học Sư phạm Hà Nội'
  WHERE school IS NULL AND is_official = true;
