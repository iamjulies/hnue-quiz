-- Allow authenticated users to delete their own attempt history (cascading to attempt_answers)

DROP POLICY IF EXISTS "attempts_delete_own" ON public.attempts;
CREATE POLICY "attempts_delete_own"
  ON public.attempts
  FOR DELETE
  TO authenticated
  USING ((SELECT auth.uid()) = user_id);

DROP POLICY IF EXISTS "attempt_answers_delete_own" ON public.attempt_answers;
CREATE POLICY "attempt_answers_delete_own"
  ON public.attempt_answers
  FOR DELETE
  TO authenticated
  USING (
    EXISTS (
      SELECT 1
      FROM public.attempts a
      WHERE a.id = attempt_answers.attempt_id
        AND a.user_id = (SELECT auth.uid())
    )
  );
