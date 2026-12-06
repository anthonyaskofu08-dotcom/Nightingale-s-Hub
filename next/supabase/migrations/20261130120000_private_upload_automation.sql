-- Nightingale's Hub
-- Owner-scoped automatic private learning processing.
-- Local preparation only. Do not deploy without explicit approval.

begin;

-- A retried upload must not create duplicate automatic learning notes.
alter table public.student_learning_responses
  add column if not exists generation_key text;

create unique index if not exists
  student_learning_responses_auto_generation_unique
  on public.student_learning_responses(material_id, generation_key)
  where generation_key is not null;

-- Replace the unrestricted worker claim signature with an owner-aware one.
drop function if exists public.claim_knowledge_processing_jobs(integer);

create or replace function public.claim_knowledge_processing_jobs(
  p_limit integer,
  p_owner_id uuid
)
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
    join public.student_materials m on m.id = q.material_id
    where q.attempts < 5
      and (
        q.status in ('pending', 'failed')
        or (
          q.status = 'processing'
          and q.locked_at < now() - interval '10 minutes'
        )
      )
      and (p_owner_id is null or m.owner_id = p_owner_id)
    order by q.created_at asc
    for update of q skip locked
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

revoke all on function
  public.claim_knowledge_processing_jobs(integer, uuid)
  from public, anon, authenticated;

grant execute on function
  public.claim_knowledge_processing_jobs(integer, uuid)
  to service_role;

commit;