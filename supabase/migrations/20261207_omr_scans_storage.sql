-- Store private compressed OMR scan images for attempt review

ALTER TABLE public.attempts
ADD COLUMN IF NOT EXISTS omr_image_path text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'omr-scans',
  'omr-scans',
  false,
  2097152,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "omr_scans_select_own" ON storage.objects;
DROP POLICY IF EXISTS "omr_scans_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "omr_scans_update_own" ON storage.objects;
DROP POLICY IF EXISTS "omr_scans_delete_own" ON storage.objects;

CREATE POLICY "omr_scans_select_own"
  ON storage.objects
  FOR SELECT
  TO authenticated
  USING (
    bucket_id = 'omr-scans'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "omr_scans_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'omr-scans'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "omr_scans_update_own"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'omr-scans'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'omr-scans'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "omr_scans_delete_own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'omr-scans'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
