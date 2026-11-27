
begin;

-- Every extracted concept begins in a pending review state.
alter table public.knowledge_engine_concepts
  add column if not exists review_status text not null default 'pending'
    check (review_status in ('pending', 'approved', 'rejected')),
  add column if not exists reviewed_by uuid references auth.users(id),
  add column if not exists reviewed_at timestamptz,
  add column if not exists review_reason text;

-- Immutable administrator decision history.
create table if not exists public.knowledge_engine_review_audit (
  id uuid primary key default gen_random_uuid(),
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('concept_approved', 'concept_rejected')),
  entity_type text not null default 'knowledge_engine_concept',
  entity_id uuid not null,
  reason text,
  created_at timestamptz not null default now()
);

alter table public.knowledge_engine_review_audit enable row level security;

revoke all on public.knowledge_engine_review_audit from anon;
revoke insert, update, delete on public.knowledge_engine_review_audit
  from authenticated;

grant select on public.knowledge_engine_review_audit to authenticated;
grant all on public.knowledge_engine_review_audit to service_role;

drop policy if exists "Global admins read knowledge review audit"
  on public.knowledge_engine_review_audit;

create policy "Global admins read knowledge review audit"
on public.knowledge_engine_review_audit
for select
to authenticated
using (public.is_global_admin());

-- Decisions are made through this server-side database function.
create or replace function public.review_knowledge_concept(
  p_concept_id uuid,
  p_decision text,
  p_reason text default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_actor uuid;
  v_updated_id uuid;
begin
  v_actor := auth.uid();

  if v_actor is null then
    raise exception 'Authentication required.';
  end if;

  if not public.is_global_admin() then
    raise exception 'Only an authorised global administrator can review concepts.';
  end if;

  if p_decision not in ('approved', 'rejected') then
    raise exception 'Invalid review decision.';
  end if;

  if p_reason is not null and length(p_reason) > 1000 then
    raise exception 'Review reason must not exceed 1000 characters.';
  end if;

  update public.knowledge_engine_concepts
  set
    review_status = p_decision,
    reviewed_by = v_actor,
    reviewed_at = now(),
    review_reason = nullif(trim(p_reason), '')
  where id = p_concept_id
    and review_status = 'pending'
  returning id into v_updated_id;

  if v_updated_id is null then
    raise exception 'Concept not found or it has already been reviewed.';
  end if;

  insert into public.knowledge_engine_review_audit (
    actor_id,
    action,
    entity_id,
    reason
  )
  values (
    v_actor,
    case
      when p_decision = 'approved' then 'concept_approved'
      else 'concept_rejected'
    end,
    v_updated_id,
    nullif(trim(p_reason), '')
  );

  return jsonb_build_object(
    'success', true,
    'concept_id', v_updated_id,
    'decision', p_decision
  );
end;
$$;

revoke all on function public.review_knowledge_concept(uuid, text, text)
  from public, anon;

grant execute on function public.review_knowledge_concept(uuid, text, text)
  to authenticated;

commit;
