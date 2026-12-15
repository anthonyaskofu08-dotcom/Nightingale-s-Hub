-- Nightingale's Hub: assignment access boundary
-- Global Admin can read assignment definitions, but cannot routinely
-- inspect submissions, marks, feedback or submitted assignment files.

begin;

drop policy if exists assignments_institution_admin_manage
  on public.assignments;

create policy assignments_institution_admin_manage
  on public.assignments
  for all
  to authenticated
  using (public.is_active_institution_admin(institution_id))
  with check (public.is_active_institution_admin(institution_id));

drop policy if exists submissions_admin_read
  on public.assignment_submissions;

create policy submissions_admin_read
  on public.assignment_submissions
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.assignments a
      where a.id = assignment_submissions.assignment_id
        and public.is_active_institution_admin(a.institution_id)
    )
  );

drop policy if exists reviews_admin_read
  on public.assignment_reviews;

create policy reviews_admin_read
  on public.assignment_reviews
  for select
  to authenticated
  using (
    exists (
      select 1
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      where s.id = assignment_reviews.submission_id
        and public.is_active_institution_admin(a.institution_id)
    )
  );

drop policy if exists assignment_files_admin_read
  on storage.objects;

create policy assignment_files_admin_read
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'assignment-files'
    and exists (
      select 1
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      where s.file_path = objects.name
        and public.is_active_institution_admin(a.institution_id)
    )
  );

commit;