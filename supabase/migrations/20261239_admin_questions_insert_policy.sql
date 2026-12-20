-- Standalone/supplemental policy ensuring Admins can INSERT/UPSERT questions on any quiz
drop policy if exists "Admins can insert all questions" on public.questions;
create policy "Admins can insert all questions"
  on public.questions
  for insert
  to authenticated
  with check (public.is_app_admin());
