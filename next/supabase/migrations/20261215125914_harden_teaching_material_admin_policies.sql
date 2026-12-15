create or replace function private.is_active_institution_admin(p_institution_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.institutions i
    join public.role_assignments ra on ra.institution_id=i.id and ra.user_id=auth.uid()
      and ra.role='institution_admin' and ra.status='active'
    join public.institution_memberships im on im.institution_id=i.id and im.user_id=auth.uid()
      and im.status='active'
    where i.id=p_institution_id and i.status in ('approved','published')
  );
$$;

create or replace function private.can_manage_institution_teaching_materials(p_institution_id uuid)
returns boolean language sql stable security definer set search_path = public, auth, private
as $$
  select private.is_active_institution_admin(p_institution_id)
    or exists (
      select 1 from public.institutions i
      join public.role_assignments ra on ra.institution_id=i.id and ra.user_id=auth.uid()
        and ra.role in ('lecturer','tutor') and ra.status='active'
      join public.institution_memberships im on im.institution_id=i.id and im.user_id=auth.uid()
        and im.status='active'
      where i.id=p_institution_id and i.status in ('approved','published')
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

grant execute on function private.is_active_institution_admin(uuid) to authenticated,service_role;
grant execute on function private.can_manage_institution_teaching_materials(uuid) to authenticated,service_role;
grant execute on function private.can_read_institution_teaching_materials(uuid,text) to authenticated,service_role;
revoke all on function private.is_active_institution_admin(uuid) from public,anon;
revoke all on function private.can_manage_institution_teaching_materials(uuid) from public,anon;
revoke all on function private.can_read_institution_teaching_materials(uuid,text) from public,anon;

drop policy if exists institution_teaching_materials_staff_update on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_update on public.institution_teaching_materials
for update to authenticated using (uploaded_by=auth.uid() or private.is_active_institution_admin(institution_id))
with check (private.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_staff_delete on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_delete on public.institution_teaching_materials
for delete to authenticated using (uploaded_by=auth.uid() or private.is_active_institution_admin(institution_id));
drop policy if exists institution_teaching_materials_storage_delete on storage.objects;
create policy institution_teaching_materials_storage_delete on storage.objects
for delete to authenticated using (
  bucket_id='institution-teaching-materials' and (
    (storage.foldername(name))[2]=auth.uid()::text
    or private.is_active_institution_admin(((storage.foldername(name))[1])::uuid)
  )
);
