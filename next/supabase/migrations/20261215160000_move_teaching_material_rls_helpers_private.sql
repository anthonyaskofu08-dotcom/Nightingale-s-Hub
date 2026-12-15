create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated, service_role;

create or replace function private.can_manage_institution_teaching_materials(p_institution_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.institutions i
    where i.id = p_institution_id and i.status in ('approved','published')
      and (
        public.is_active_institution_admin(i.id)
        or exists (
          select 1 from public.role_assignments ra
          join public.institution_memberships im on im.institution_id=ra.institution_id
            and im.user_id=ra.user_id and im.status='active'
          where ra.user_id=auth.uid() and ra.institution_id=i.id
            and ra.role in ('lecturer','tutor') and ra.status='active'
        )
      )
  );
$$;

create or replace function private.can_read_institution_teaching_materials(p_institution_id uuid,p_publication_status text)
returns boolean language sql stable security definer set search_path = public, auth, private
as $$
  select private.can_manage_institution_teaching_materials(p_institution_id)
    or (
      p_publication_status='published'
      and exists (
        select 1 from public.institutions i
        join public.role_assignments ra on ra.institution_id=i.id and ra.user_id=auth.uid()
          and ra.role='institutional_student' and ra.status='active'
        join public.institution_memberships im on im.institution_id=i.id and im.user_id=auth.uid()
          and im.status='active'
        where i.id=p_institution_id and i.status in ('approved','published')
      )
    );
$$;

drop policy if exists institution_teaching_materials_read on public.institution_teaching_materials;
create policy institution_teaching_materials_read on public.institution_teaching_materials
for select to authenticated using (private.can_read_institution_teaching_materials(institution_id,publication_status));
drop policy if exists institution_teaching_materials_staff_insert on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_insert on public.institution_teaching_materials
for insert to authenticated with check (uploaded_by=auth.uid() and private.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_staff_update on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_update on public.institution_teaching_materials
for update to authenticated using (uploaded_by=auth.uid() or public.is_active_institution_admin(institution_id))
with check (private.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_staff_delete on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_delete on public.institution_teaching_materials
for delete to authenticated using (uploaded_by=auth.uid() or public.is_active_institution_admin(institution_id));

drop policy if exists institution_teaching_materials_storage_insert on storage.objects;
create policy institution_teaching_materials_storage_insert on storage.objects
for insert to authenticated with check (
  bucket_id='institution-teaching-materials' and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[2]=auth.uid()::text
  and private.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
);
drop policy if exists institution_teaching_materials_storage_read on storage.objects;
create policy institution_teaching_materials_storage_read on storage.objects
for select to authenticated using (
  bucket_id='institution-teaching-materials' and exists (
    select 1 from public.institution_teaching_materials m where m.storage_path=objects.name
    and private.can_read_institution_teaching_materials(m.institution_id,m.publication_status)
  )
);
drop policy if exists institution_teaching_materials_storage_update on storage.objects;
create policy institution_teaching_materials_storage_update on storage.objects
for update to authenticated using (
  bucket_id='institution-teaching-materials' and (storage.foldername(name))[2]=auth.uid()::text
  and private.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
) with check (
  bucket_id='institution-teaching-materials' and (storage.foldername(name))[2]=auth.uid()::text
  and private.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
);

grant execute on function private.can_manage_institution_teaching_materials(uuid) to authenticated, service_role;
grant execute on function private.can_read_institution_teaching_materials(uuid,text) to authenticated, service_role;
revoke all on function private.can_manage_institution_teaching_materials(uuid) from public, anon;
revoke all on function private.can_read_institution_teaching_materials(uuid,text) from public, anon;
drop function if exists public.can_read_institution_teaching_materials(uuid,text);
drop function if exists public.can_manage_institution_teaching_materials(uuid);
