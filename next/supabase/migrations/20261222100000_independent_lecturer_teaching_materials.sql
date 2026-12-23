-- Extend the existing teaching-material workflow to independent lecturers.
-- Institution-linked lecturer access remains governed by the existing policies.

begin;

alter table public.institution_teaching_materials
  alter column institution_id drop not null;

alter table public.institution_teaching_materials
  drop constraint if exists institution_teaching_materials_mime_type_check;

alter table public.institution_teaching_materials
  add constraint institution_teaching_materials_mime_type_check
  check (mime_type in (
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'image/jpeg',
    'image/png',
    'image/webp'
  ));

create or replace function public.can_manage_independent_lecturer_materials(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select p_user_id = auth.uid()
    and exists (
      select 1
      from public.role_assignments ra
      where ra.user_id = p_user_id
        and ra.role = 'independent_lecturer'
        and ra.status = 'active'
        and ra.institution_id is null
    )
    and exists (
      select 1
      from public.student_platform_subscriptions s
      where s.student_id = p_user_id
        and s.status = 'active'
        and (s.starts_at is null or s.starts_at <= now())
        and (s.ends_at is null or s.ends_at > now())
    );
$$;

revoke all on function public.can_manage_independent_lecturer_materials(uuid)
  from public, anon;
grant execute on function public.can_manage_independent_lecturer_materials(uuid)
  to authenticated;

drop policy if exists independent_lecturer_materials_owner_read
  on public.institution_teaching_materials;
create policy independent_lecturer_materials_owner_read
  on public.institution_teaching_materials
  for select to authenticated
  using (
    institution_id is null
    and uploaded_by = auth.uid()
    and public.can_manage_independent_lecturer_materials(auth.uid())
  );

drop policy if exists independent_lecturer_materials_student_read
  on public.institution_teaching_materials;
create policy independent_lecturer_materials_student_read
  on public.institution_teaching_materials
  for select to authenticated
  using (institution_id is null and publication_status = 'published');

drop policy if exists independent_lecturer_materials_insert
  on public.institution_teaching_materials;
create policy independent_lecturer_materials_insert
  on public.institution_teaching_materials
  for insert to authenticated
  with check (
    institution_id is null
    and uploaded_by = auth.uid()
    and public.can_manage_independent_lecturer_materials(auth.uid())
  );

drop policy if exists independent_lecturer_materials_update
  on public.institution_teaching_materials;
create policy independent_lecturer_materials_update
  on public.institution_teaching_materials
  for update to authenticated
  using (
    institution_id is null
    and uploaded_by = auth.uid()
    and public.can_manage_independent_lecturer_materials(auth.uid())
  )
  with check (
    institution_id is null
    and uploaded_by = auth.uid()
    and public.can_manage_independent_lecturer_materials(auth.uid())
  );

drop policy if exists independent_lecturer_materials_delete
  on public.institution_teaching_materials;
create policy independent_lecturer_materials_delete
  on public.institution_teaching_materials
  for delete to authenticated
  using (
    institution_id is null
    and uploaded_by = auth.uid()
    and public.can_manage_independent_lecturer_materials(auth.uid())
  );

-- Replace the existing storage write policies so the independent folder
-- is handled safely without attempting to cast the word "independent" to UUID.
drop policy if exists institution_teaching_materials_storage_insert on storage.objects;
create policy institution_teaching_materials_storage_insert
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'institution-teaching-materials'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[2] = auth.uid()::text
    and case
      when (storage.foldername(name))[1] = 'independent'
        then public.can_manage_independent_lecturer_materials(auth.uid())
      else public.can_manage_institution_teaching_materials(
        ((storage.foldername(name))[1])::uuid
      )
    end
  );

drop policy if exists institution_teaching_materials_storage_read on storage.objects;
create policy institution_teaching_materials_storage_read
  on storage.objects for select to authenticated
  using (
    bucket_id = 'institution-teaching-materials'
    and exists (
      select 1
      from public.institution_teaching_materials m
      where m.storage_path = objects.name
        and (
          (m.institution_id is null and (
            m.uploaded_by = auth.uid()
            or m.publication_status = 'published'
          ))
          or (
            m.institution_id is not null
            and public.can_read_institution_teaching_materials(
              m.institution_id, m.publication_status
            )
          )
        )
    )
  );

drop policy if exists institution_teaching_materials_storage_update on storage.objects;
create policy institution_teaching_materials_storage_update
  on storage.objects for update to authenticated
  using (
    bucket_id = 'institution-teaching-materials'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[2] = auth.uid()::text
    and case
      when (storage.foldername(name))[1] = 'independent'
        then public.can_manage_independent_lecturer_materials(auth.uid())
      else public.can_manage_institution_teaching_materials(
        ((storage.foldername(name))[1])::uuid
      )
    end
  )
  with check (
    bucket_id = 'institution-teaching-materials'
    and array_length(storage.foldername(name), 1) = 2
    and (storage.foldername(name))[2] = auth.uid()::text
    and case
      when (storage.foldername(name))[1] = 'independent'
        then public.can_manage_independent_lecturer_materials(auth.uid())
      else public.can_manage_institution_teaching_materials(
        ((storage.foldername(name))[1])::uuid
      )
    end
  );

drop policy if exists institution_teaching_materials_storage_delete on storage.objects;
create policy institution_teaching_materials_storage_delete
  on storage.objects for delete to authenticated
  using (
    bucket_id = 'institution-teaching-materials'
    and array_length(storage.foldername(name), 1) = 2
    and (
      (
        (storage.foldername(name))[1] = 'independent'
        and (storage.foldername(name))[2] = auth.uid()::text
        and public.can_manage_independent_lecturer_materials(auth.uid())
      )
      or (
        (storage.foldername(name))[1] <> 'independent'
        and (
          (storage.foldername(name))[2] = auth.uid()::text
          or public.is_active_institution_admin(
            ((storage.foldername(name))[1])::uuid
          )
        )
      )
    )
  );

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain',
  'image/jpeg',
  'image/png',
  'image/webp'
]
where id = 'institution-teaching-materials';

commit;
