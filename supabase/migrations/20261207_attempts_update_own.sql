-- Allow users to update their own attempt summary & answers (used when editing verified OMR results on the same scan)
DROP POLICY IF EXISTS "attempts_update_own" ON public.attempts;
CREATE POLICY "attempts_update_own"
  ON public.attempts
  FOR UPDATE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id)
  WITH CHECK ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "attempt_answers_update_own" ON public.attempt_answers;
CREATE POLICY "attempt_answers_update_own"
  ON public.attempt_answers
  FOR UPDATE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attempts a
      WHERE a.id = attempt_answers.attempt_id
        AND a.user_id = (SELECT auth.uid())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.attempts a
      WHERE a.id = attempt_answers.attempt_id
        AND a.user_id = (SELECT auth.uid())
    )
  );
