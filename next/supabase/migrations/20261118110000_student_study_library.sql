
-- Nightingale's Hub: private student study library
-- Separate from the assignment-files bucket.

create table if not exists public.student_materials (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  institution_id uuid references public.institutions(id) on delete set null,
  title text not null,
  category text not null default 'Study notes',
  file_name text not null,
  storage_path text not null unique,
  mime_type text not null,
  file_size bigint not null check (file_size > 0 and file_size <= 26214400),
  processing_status text not null default 'pending'
    check (processing_status in (
      'pending', 'processing', 'completed', 'failed', 'needs_review'
    )),
  extracted_text text,
  extracted_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_materials_owner_created_idx
  on public.student_materials(owner_id, created_at desc);

create index if not exists student_materials_institution_idx
  on public.student_materials(institution_id)
  where institution_id is not null;

alter table public.student_materials enable row level security;

drop policy if exists student_materials_owner_read
  on public.student_materials;
create policy student_materials_owner_read
  on public.student_materials
  for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists student_materials_owner_insert
  on public.student_materials;
create policy student_materials_owner_insert
  on public.student_materials
  for insert to authenticated
  with check (owner_id = auth.uid());

drop policy if exists student_materials_owner_update
  on public.student_materials;
create policy student_materials_owner_update
  on public.student_materials
  for update to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists student_materials_owner_delete
  on public.student_materials;
create policy student_materials_owner_delete
  on public.student_materials
  for delete to authenticated
  using (owner_id = auth.uid());

revoke all on public.student_materials from anon, authenticated;
grant select, insert, update, delete
  on public.student_materials to authenticated;

-- Each uploaded material automatically enters the processing queue.
create table if not exists public.knowledge_processing_queue (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null unique
    references public.student_materials(id) on delete cascade,
  status text not null default 'pending'
    check (status in (
      'pending', 'processing', 'completed', 'failed', 'needs_review'
    )),
  attempts integer not null default 0,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists knowledge_processing_queue_pending_idx
  on public.knowledge_processing_queue(status, created_at)
  where status in ('pending', 'failed');

alter table public.knowledge_processing_queue enable row level security;

drop policy if exists knowledge_queue_owner_read
  on public.knowledge_processing_queue;
create policy knowledge_queue_owner_read
  on public.knowledge_processing_queue
  for select to authenticated
  using (
    exists (
      select 1
      from public.student_materials m
      where m.id = material_id
        and m.owner_id = auth.uid()
    )
  );

revoke all on public.knowledge_processing_queue from anon, authenticated;
grant select on public.knowledge_processing_queue to authenticated;

create or replace function public.enqueue_student_material()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.knowledge_processing_queue(material_id)
  values (new.id)
  on conflict (material_id) do nothing;

  return new;
end;
$$;

drop trigger if exists student_material_enqueue_processing
  on public.student_materials;

create trigger student_material_enqueue_processing
after insert on public.student_materials
for each row execute function public.enqueue_student_material();

-- Private storage bucket dedicated to student study materials.
insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'student-study-library',
  'student-study-library',
  false,
  26214400,
  array[
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain'
  ]
)
on conflict (id) do nothing;

drop policy if exists student_library_upload_own
  on storage.objects;
create policy student_library_upload_own
  on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'student-study-library'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists student_library_read_own
  on storage.objects;
create policy student_library_read_own
  on storage.objects
  for select to authenticated
  using (
    bucket_id = 'student-study-library'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists student_library_delete_own
  on storage.objects;
create policy student_library_delete_own
  on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'student-study-library'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
