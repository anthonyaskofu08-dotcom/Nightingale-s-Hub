-- Nightingale's Hub Knowledge Engine foundation
-- Local preparation only. Review and test before applying to Supabase.
-- Student originals remain private; the worker is the only processing writer.

begin;

-- Processing lease and lifecycle fields on the existing queue.
alter table public.knowledge_processing_queue
  add column if not exists locked_at timestamptz,
  add column if not exists locked_by text,
  add column if not exists started_at timestamptz,
  add column if not exists finished_at timestamptz,
  add column if not exists error_code text;

-- Keep student-owned descriptive metadata separate from server-controlled
-- processing metadata and extracted source text.
alter table public.student_materials
  add column if not exists content_sha256 text,
  add column if not exists privacy_review_status text not null default 'not_checked'
    check (privacy_review_status in ('not_checked', 'clear', 'flagged', 'needs_human_review')),
  add column if not exists extraction_version text;

create index if not exists student_materials_content_hash_idx
  on public.student_materials(owner_id, content_sha256)
  where content_sha256 is not null;

-- Processing audit trail. No free-text summaries, prompts, passages or
-- extracted document content are stored here.
create table if not exists public.knowledge_engine_runs (
  id uuid primary key default gen_random_uuid(),
  queue_id uuid not null references public.knowledge_processing_queue(id) on delete cascade,
  material_id uuid not null references public.student_materials(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  status text not null check (status in ('processing', 'completed', 'failed', 'needs_review')),
  stage text not null check (stage in (
    'queued', 'file_validation', 'text_extraction', 'privacy_screening',
    'concept_extraction', 'awaiting_concept_review', 'draft_generation',
    'quality_review', 'completed', 'failed'
  )),
  error_code text check (
    error_code is null or error_code in (
      'unsupported_file', 'file_unreadable', 'file_too_large',
      'privacy_flagged', 'extraction_failed', 'provider_unavailable',
      'processing_limit_reached', 'internal_error'
    )
  ),
  started_at timestamptz not null default now(),
  finished_at timestamptz
);

create index if not exists knowledge_engine_runs_owner_idx
  on public.knowledge_engine_runs(owner_id, started_at desc);

create index if not exists knowledge_engine_runs_material_idx
  on public.knowledge_engine_runs(material_id, started_at desc);

alter table public.knowledge_engine_runs enable row level security;

drop policy if exists knowledge_engine_runs_owner_read
  on public.knowledge_engine_runs;
create policy knowledge_engine_runs_owner_read
  on public.knowledge_engine_runs
  for select to authenticated
  using (owner_id = auth.uid() or public.is_global_admin());

revoke all on public.knowledge_engine_runs from anon, authenticated;
grant select on public.knowledge_engine_runs to authenticated;
grant all on public.knowledge_engine_runs to service_role;

-- Candidate concepts are de-identified labels only. No source passages or
-- extracted document text belong in this table. A privacy gate must run
-- before concepts are inserted or sent to an external AI provider.
create table if not exists public.knowledge_engine_concepts (
  id uuid primary key default gen_random_uuid(),
  material_id uuid not null references public.student_materials(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  concept text not null check (length(concept) between 2 and 160),
  concept_hash text not null,
  review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  unique(material_id, concept_hash)
);

create index if not exists knowledge_engine_concepts_review_idx
  on public.knowledge_engine_concepts(review_status, created_at);

alter table public.knowledge_engine_concepts enable row level security;

drop policy if exists knowledge_engine_concepts_owner_read
  on public.knowledge_engine_concepts;
create policy knowledge_engine_concepts_owner_read
  on public.knowledge_engine_concepts
  for select to authenticated
  using (owner_id = auth.uid() or public.is_global_admin());

revoke all on public.knowledge_engine_concepts from anon, authenticated;
grant select on public.knowledge_engine_concepts to authenticated;
grant all on public.knowledge_engine_concepts to service_role;

-- Independently written educational material starts as an unpublished draft.
-- It must never be published merely because AI generation succeeded.
create table if not exists public.knowledge_engine_drafts (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content_markdown text not null,
  concept_ids uuid[] not null default '{}'::uuid[],
  source_material_ids uuid[] not null default '{}'::uuid[],
  generation_provider text not null default 'openai',
  generation_model text,
  review_status text not null default 'draft'
    check (review_status in ('draft', 'needs_review', 'approved', 'published', 'rejected')),
  privacy_check_status text not null default 'pending'
    check (privacy_check_status in ('pending', 'passed', 'failed', 'needs_human_review')),
  source_check_status text not null default 'pending'
    check (source_check_status in ('pending', 'passed', 'failed', 'needs_human_review')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  reviewed_at timestamptz,
  reviewed_by uuid references auth.users(id) on delete set null,
  published_at timestamptz
);

create index if not exists knowledge_engine_drafts_review_idx
  on public.knowledge_engine_drafts(review_status, created_at desc);

alter table public.knowledge_engine_drafts enable row level security;

drop policy if exists knowledge_engine_drafts_global_read
  on public.knowledge_engine_drafts;
create policy knowledge_engine_drafts_global_read
  on public.knowledge_engine_drafts
  for select to authenticated
  using (public.is_global_admin());

revoke all on public.knowledge_engine_drafts from anon, authenticated;
grant select on public.knowledge_engine_drafts to authenticated;
grant all on public.knowledge_engine_drafts to service_role;

-- Clients may insert only upload metadata. The owner_id is still checked by
-- the existing RLS insert policy. institution_id and processing fields are
-- deliberately server-controlled and cannot be supplied by the client.
revoke insert, update on public.student_materials from anon, authenticated;
grant insert (
  owner_id, title, category, file_name, storage_path, mime_type, file_size
) on public.student_materials to authenticated;
grant update (title, category)
  on public.student_materials to authenticated;

-- Queue records remain owner-readable, but clients cannot create or alter jobs.
revoke insert, update, delete on public.knowledge_processing_queue from anon, authenticated;
grant select on public.knowledge_processing_queue to authenticated;
grant all on public.knowledge_processing_queue to service_role;

-- Atomically claim jobs. Only a service-role request can call this function.
-- The worker receives storage metadata, not document contents.
create or replace function public.claim_knowledge_processing_jobs(p_limit integer default 1)
returns table (
  queue_id uuid,
  material_id uuid,
  owner_id uuid,
  institution_id uuid,
  storage_path text,
  file_name text,
  mime_type text,
  file_size bigint,
  title text,
  category text,
  attempts integer
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'forbidden';
  end if;

  return query
  with candidates as (
    select q.id
    from public.knowledge_processing_queue q
    where q.status in ('pending', 'failed')
      and q.attempts < 5
    order by q.created_at asc
    for update skip locked
    limit least(greatest(coalesce(p_limit, 1), 1), 10)
  ),
  claimed as (
    update public.knowledge_processing_queue q
    set status = 'processing',
        attempts = q.attempts + 1,
        locked_at = now(),
        locked_by = 'knowledge-engine',
        started_at = now(),
        finished_at = null,
        last_error = null,
        error_code = null,
        updated_at = now()
    from candidates c
    where q.id = c.id
    returning q.id as queue_id, q.material_id, q.attempts
  ),
  updated_materials as (
    update public.student_materials m
    set processing_status = 'processing',
        updated_at = now()
    from claimed c
    where m.id = c.material_id
    returning
      m.id as material_id,
      m.owner_id,
      m.institution_id,
      m.storage_path,
      m.file_name,
      m.mime_type,
      m.file_size,
      m.title,
      m.category
  )
  select
    c.queue_id,
    u.material_id,
    u.owner_id,
    u.institution_id,
    u.storage_path,
    u.file_name,
    u.mime_type,
    u.file_size,
    u.title,
    u.category,
    c.attempts
  from updated_materials u
  join claimed c on c.material_id = u.material_id;
end;
$$;

revoke all on function public.claim_knowledge_processing_jobs(integer)
  from public, anon, authenticated;
grant execute on function public.claim_knowledge_processing_jobs(integer)
  to service_role;

commit;
