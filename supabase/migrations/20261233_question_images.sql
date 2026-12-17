-- Add optional image attachment column for questions and public storage bucket

ALTER TABLE public.questions
ADD COLUMN IF NOT EXISTS image_url text;

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'question-images',
  'question-images',
  true,
  2097152,
  ARRAY['image/webp', 'image/jpeg', 'image/png']
)
ON CONFLICT (id) DO UPDATE SET
  public = EXCLUDED.public,
  file_size_limit = EXCLUDED.file_size_limit,
  allowed_mime_types = EXCLUDED.allowed_mime_types;

DROP POLICY IF EXISTS "question_images_select_public" ON storage.objects;
DROP POLICY IF EXISTS "question_images_insert_own" ON storage.objects;
DROP POLICY IF EXISTS "question_images_update_own" ON storage.objects;
DROP POLICY IF EXISTS "question_images_delete_own" ON storage.objects;

CREATE POLICY "question_images_select_public"
  ON storage.objects
  FOR SELECT
  TO public
  USING (bucket_id = 'question-images');

CREATE POLICY "question_images_insert_own"
  ON storage.objects
  FOR INSERT
  TO authenticated
  WITH CHECK (
    bucket_id = 'question-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "question_images_update_own"
  ON storage.objects
  FOR UPDATE
  TO authenticated
  USING (
    bucket_id = 'question-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  )
  WITH CHECK (
    bucket_id = 'question-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

CREATE POLICY "question_images_delete_own"
  ON storage.objects
  FOR DELETE
  TO authenticated
  USING (
    bucket_id = 'question-images'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );
