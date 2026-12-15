-- Nightingale's Hub
-- Private Knowledge Engine access and recognised Shorts contributors.

begin;

-- 1. Private processing records are visible only to their owner.
drop policy if exists knowledge_engine_runs_owner_read
  on public.knowledge_engine_runs;

create policy knowledge_engine_runs_owner_read
  on public.knowledge_engine_runs
  for select to authenticated
  using (owner_id = auth.uid());

drop policy if exists knowledge_engine_concepts_owner_read
  on public.knowledge_engine_concepts;

create policy knowledge_engine_concepts_owner_read
  on public.knowledge_engine_concepts
  for select to authenticated
  using (owner_id = auth.uid());

-- 2. Remove the manual Global Admin concept-approval workflow.
-- Evidence assessment and processing remain server-controlled.
drop function if exists public.review_knowledge_concept(uuid, text, text);

-- Preserve historical audit records, but remove the retired manual-review
-- interface and prevent ordinary authenticated users from reading the audit.
drop policy if exists "Global admins read knowledge review audit"
  on public.knowledge_engine_review_audit;

revoke all on public.knowledge_engine_review_audit
  from anon, authenticated;

-- 3. Restore recognised account-role restrictions for Shorts uploads.
drop policy if exists nightingale_shorts_contributor_insert
  on public.nightingale_shorts;

create policy nightingale_shorts_contributor_insert
  on public.nightingale_shorts
  for insert to authenticated
  with check (
    owner_id = auth.uid()
    and moderation_status = 'pending'
    and published_at is null
    and removed_at is null
    and exists (
      select 1
      from public.role_assignments ra
      where ra.user_id = auth.uid()
        and ra.status = 'active'
        and ra.role in (
          'independent_student',
          'institutional_student',
          'tutor',
          'lecturer',
          'global_admin'
        )
    )
  );

-- 4. Keep uploader attribution limited to recognised platform roles.
alter table public.nightingale_shorts
  drop constraint if exists nightingale_shorts_uploader_role_check;

alter table public.nightingale_shorts
  add constraint nightingale_shorts_uploader_role_check
  check (
    uploader_role is null
    or uploader_role in (
      'independent_student',
      'institutional_student',
      'tutor',
      'lecturer',
      'global_admin'
    )
  );

commit;