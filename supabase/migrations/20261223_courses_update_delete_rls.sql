-- Allow authenticated creators to update/delete their own non-official custom courses
drop policy if exists "Users can update own custom courses" on public.courses;
create policy "Users can update own custom courses"
  on public.courses
  for update
  to authenticated
  using (auth.uid() = created_by and coalesce(is_official, false) = false)
  with check (auth.uid() = created_by and coalesce(is_official, false) = false);

drop policy if exists "Users can delete own custom courses" on public.courses;
create policy "Users can delete own custom courses"
  on public.courses
  for delete
  to authenticated
  using (auth.uid() = created_by and coalesce(is_official, false) = false);
