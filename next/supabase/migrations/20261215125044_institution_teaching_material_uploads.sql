-- Institution-scoped lecturer teaching materials with private storage and role-aware access.
create table if not exists public.institution_teaching_materials (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null default 'Lecture material' check (char_length(category) between 1 and 80),
  programme text,
  unit text,
  topic text,
  file_name text not null check (char_length(file_name) between 1 and 255),
  storage_path text not null unique,
  mime_type text not null check (mime_type in (
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain',
    'image/jpeg',
    'image/png',
    'image/webp'
  )),
  file_size bigint not null check (file_size > 0 and file_size <= 26214400),
  publication_status text not null default 'published' check (publication_status in ('draft','published','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists institution_teaching_materials_institution_status_idx
  on public.institution_teaching_materials (institution_id, publication_status, created_at desc);
create index if not exists institution_teaching_materials_uploader_idx
  on public.institution_teaching_materials (uploaded_by, created_at desc);

create or replace function public.can_manage_institution_teaching_materials(p_institution_id uuid)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select exists (
    select 1 from public.institutions i
    where i.id = p_institution_id and i.status in ('approved','published')
      and (
        public.is_active_institution_admin(i.id)
        or exists (
          select 1 from public.role_assignments ra
          join public.institution_memberships im
            on im.institution_id = ra.institution_id and im.user_id = ra.user_id and im.status = 'active'
          where ra.user_id = auth.uid() and ra.institution_id = i.id
            and ra.role in ('lecturer','tutor') and ra.status = 'active'
        )
      )
  );
$$;

create or replace function public.can_read_institution_teaching_materials(p_institution_id uuid, p_publication_status text)
returns boolean language sql stable security definer set search_path = public, auth
as $$
  select public.can_manage_institution_teaching_materials(p_institution_id)
    or (
      p_publication_status = 'published'
      and exists (
        select 1 from public.institutions i
        join public.role_assignments ra on ra.institution_id = i.id and ra.user_id = auth.uid()
          and ra.role = 'institutional_student' and ra.status = 'active'
        join public.institution_memberships im on im.institution_id = i.id and im.user_id = auth.uid()
          and im.status = 'active'
        where i.id = p_institution_id and i.status in ('approved','published')
      )
    );
$$;

alter table public.institution_teaching_materials enable row level security;
drop policy if exists institution_teaching_materials_staff_read on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_read on public.institution_teaching_materials
for select to authenticated using (public.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_student_read on public.institution_teaching_materials;
create policy institution_teaching_materials_student_read on public.institution_teaching_materials
for select to authenticated using (publication_status = 'published' and public.can_read_institution_teaching_materials(institution_id, publication_status));
drop policy if exists institution_teaching_materials_staff_insert on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_insert on public.institution_teaching_materials
for insert to authenticated with check (uploaded_by = auth.uid() and public.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_staff_update on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_update on public.institution_teaching_materials
for update to authenticated using (uploaded_by = auth.uid() or public.is_active_institution_admin(institution_id))
with check (public.can_manage_institution_teaching_materials(institution_id));
drop policy if exists institution_teaching_materials_staff_delete on public.institution_teaching_materials;
create policy institution_teaching_materials_staff_delete on public.institution_teaching_materials
for delete to authenticated using (uploaded_by = auth.uid() or public.is_active_institution_admin(institution_id));

insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types)
values ('institution-teaching-materials','institution-teaching-materials',false,26214400,array[
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'text/plain','image/jpeg','image/png','image/webp'
])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists institution_teaching_materials_storage_insert on storage.objects;
create policy institution_teaching_materials_storage_insert on storage.objects
for insert to authenticated with check (
  bucket_id='institution-teaching-materials' and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[2]=auth.uid()::text
  and public.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
);
drop policy if exists institution_teaching_materials_storage_read on storage.objects;
create policy institution_teaching_materials_storage_read on storage.objects
for select to authenticated using (
  bucket_id='institution-teaching-materials' and exists (
    select 1 from public.institution_teaching_materials m where m.storage_path=objects.name
    and public.can_read_institution_teaching_materials(m.institution_id,m.publication_status)
  )
);
drop policy if exists institution_teaching_materials_storage_update on storage.objects;
create policy institution_teaching_materials_storage_update on storage.objects
for update to authenticated using (
  bucket_id='institution-teaching-materials' and (storage.foldername(name))[2]=auth.uid()::text
  and public.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
) with check (
  bucket_id='institution-teaching-materials' and (storage.foldername(name))[2]=auth.uid()::text
  and public.can_manage_institution_teaching_materials(((storage.foldername(name))[1])::uuid)
);
drop policy if exists institution_teaching_materials_storage_delete on storage.objects;
create policy institution_teaching_materials_storage_delete on storage.objects
for delete to authenticated using (
  bucket_id='institution-teaching-materials' and (
    (storage.foldername(name))[2]=auth.uid()::text
    or public.is_active_institution_admin(((storage.foldername(name))[1])::uuid)
  )
);
