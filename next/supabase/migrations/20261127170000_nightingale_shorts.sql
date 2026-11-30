-- Nightingale's Hub: public educational short videos with automated medical relevance screening.
-- Files remain in private storage; only approved videos are served using signed URLs.

create table if not exists public.nightingale_shorts (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete restrict,
  institution_id uuid references public.institutions(id) on delete set null,
  title text not null check (char_length(trim(title)) between 3 and 140),
  description text not null default '' check (char_length(description) <= 2000),
  category text not null check (category in (
    'Fundamentals of Nursing', 'Medical-Surgical Nursing', 'Pharmacology',
    'Anatomy and Physiology', 'Clinical Skills', 'Midwifery',
    'Community Health Nursing', 'Mental Health Nursing', 'Paediatric Nursing',
    'Maternal and Newborn Health', 'Other Healthcare'
  )),
  programme text,
  unit text,
  topic text,
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('video/mp4', 'video/webm', 'video/quicktime')),
  file_size bigint not null check (file_size > 0 and file_size <= 104857600),
  duration_seconds integer not null check (duration_seconds between 30 and 300),
  transcript text,
  captions_path text,
  visibility text not null default 'public' check (visibility = 'public'),
  moderation_status text not null default 'pending' check (moderation_status in (
    'pending', 'processing', 'approved', 'flagged', 'rejected', 'failed'
  )),
  medical_relevance text check (medical_relevance in ('medical', 'non_medical', 'uncertain')),
  moderation_labels jsonb not null default '[]'::jsonb,
  moderation_confidence numeric(5,4) check (moderation_confidence is null or moderation_confidence between 0 and 1),
  moderation_reason text,
  moderation_provider text,
  moderation_checked_at timestamptz,
  published_at timestamptz,
  removed_at timestamptz,
  removed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists nightingale_shorts_public_feed_idx
  on public.nightingale_shorts(published_at desc)
  where moderation_status = 'approved' and removed_at is null;
create index if not exists nightingale_shorts_owner_idx
  on public.nightingale_shorts(owner_id, created_at desc);
create index if not exists nightingale_shorts_moderation_idx
  on public.nightingale_shorts(moderation_status, created_at desc);

alter table public.nightingale_shorts enable row level security;

-- Public feed is visible to signed-in platform users only after automated approval.
drop policy if exists nightingale_shorts_public_feed_read on public.nightingale_shorts;
create policy nightingale_shorts_public_feed_read on public.nightingale_shorts
  for select to authenticated
  using (moderation_status = 'approved' and removed_at is null and visibility = 'public');

-- Contributors can always see their own submissions and their moderation result.
drop policy if exists nightingale_shorts_owner_read on public.nightingale_shorts;
create policy nightingale_shorts_owner_read on public.nightingale_shorts
  for select to authenticated using (owner_id = auth.uid());

-- Global administrators can inspect every submission, including flagged/unpublished videos.
drop policy if exists nightingale_shorts_admin_read on public.nightingale_shorts;
create policy nightingale_shorts_admin_read on public.nightingale_shorts
  for select to authenticated using (
    exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
  );

-- Only recognised student, teaching and global-admin roles may upload.
drop policy if exists nightingale_shorts_contributor_insert on public.nightingale_shorts;
create policy nightingale_shorts_contributor_insert on public.nightingale_shorts
  for insert to authenticated with check (
    owner_id = auth.uid()
    and moderation_status = 'pending'
    and published_at is null
    and removed_at is null
    and exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.status = 'active'
        and ra.role in ('independent_student', 'institutional_student', 'tutor', 'lecturer', 'global_admin'))
  );

-- Owners may edit their own metadata; a trigger below protects moderation fields.
drop policy if exists nightingale_shorts_owner_update on public.nightingale_shorts;
create policy nightingale_shorts_owner_update on public.nightingale_shorts
  for update to authenticated using (owner_id = auth.uid()) with check (owner_id = auth.uid());

drop policy if exists nightingale_shorts_admin_update on public.nightingale_shorts;
create policy nightingale_shorts_admin_update on public.nightingale_shorts
  for update to authenticated using (
    exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
  ) with check (
    exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
  );

drop policy if exists nightingale_shorts_owner_delete on public.nightingale_shorts;
create policy nightingale_shorts_owner_delete on public.nightingale_shorts
  for delete to authenticated using (owner_id = auth.uid());

drop policy if exists nightingale_shorts_admin_delete on public.nightingale_shorts;
create policy nightingale_shorts_admin_delete on public.nightingale_shorts
  for delete to authenticated using (
    exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
  );

-- Prevent contributors from approving their own videos or altering attribution/storage metadata.
create or replace function public.protect_nightingale_short_moderation_fields()
returns trigger language plpgsql security invoker set search_path = pg_catalog, public
as $$
begin
  if auth.role() = 'authenticated' and not exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active'
  ) then
    if new.owner_id is distinct from old.owner_id
      or new.uploader_display_name is distinct from old.uploader_display_name
      or new.uploader_role is distinct from old.uploader_role
      or new.institution_id is distinct from old.institution_id
      or new.storage_path is distinct from old.storage_path
      or new.mime_type is distinct from old.mime_type
      or new.file_size is distinct from old.file_size
      or new.duration_seconds is distinct from old.duration_seconds
      or new.transcript is distinct from old.transcript
      or new.captions_path is distinct from old.captions_path
      or new.moderation_status is distinct from old.moderation_status
      or new.medical_relevance is distinct from old.medical_relevance
      or new.moderation_labels is distinct from old.moderation_labels
      or new.moderation_confidence is distinct from old.moderation_confidence
      or new.moderation_reason is distinct from old.moderation_reason
      or new.moderation_provider is distinct from old.moderation_provider
      or new.moderation_checked_at is distinct from old.moderation_checked_at
      or new.published_at is distinct from old.published_at
      or new.removed_at is distinct from old.removed_at
      or new.removed_by is distinct from old.removed_by then
      raise exception 'Only the moderation service or a global administrator may change protected video fields.';
    end if;
  end if;
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists protect_nightingale_short_moderation_fields on public.nightingale_shorts;
create trigger protect_nightingale_short_moderation_fields
  before update on public.nightingale_shorts
  for each row execute function public.protect_nightingale_short_moderation_fields();

-- Durable audit trail for platform-admin edits, removals and moderation decisions.
create table if not exists public.nightingale_shorts_admin_audit (
  id uuid primary key default gen_random_uuid(),
  short_id uuid,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('edit', 'remove', 'restore', 'moderate')),
  reason text,
  before_state jsonb,
  after_state jsonb,
  created_at timestamptz not null default now()
);
create index if not exists nightingale_shorts_admin_audit_created_idx
  on public.nightingale_shorts_admin_audit(created_at desc);
create index if not exists nightingale_shorts_admin_audit_short_idx
  on public.nightingale_shorts_admin_audit(short_id, created_at desc);
alter table public.nightingale_shorts_admin_audit enable row level security;
revoke all on public.nightingale_shorts_admin_audit from anon, authenticated;
grant all on public.nightingale_shorts_admin_audit to service_role;

-- Keep video objects private. Approved feed playback will use expiring signed URLs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('nightingale-shorts', 'nightingale-shorts', false, 104857600,
  array['video/mp4', 'video/webm', 'video/quicktime'])
on conflict (id) do update set public = false, file_size_limit = 104857600,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists nightingale_shorts_storage_insert_own on storage.objects;
create policy nightingale_shorts_storage_insert_own on storage.objects
  for insert to authenticated with check (
    bucket_id = 'nightingale-shorts' and (storage.foldername(name))[1] = auth.uid()::text
  );
drop policy if exists nightingale_shorts_storage_read_own on storage.objects;
create policy nightingale_shorts_storage_read_own on storage.objects
  for select to authenticated using (
    bucket_id = 'nightingale-shorts' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.role_assignments ra
        where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
    )
  );
drop policy if exists nightingale_shorts_storage_update_own on storage.objects;
create policy nightingale_shorts_storage_update_own on storage.objects
  for update to authenticated using (
    bucket_id = 'nightingale-shorts' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.role_assignments ra
        where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
    )
  ) with check (
    bucket_id = 'nightingale-shorts' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.role_assignments ra
        where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
    )
  );
drop policy if exists nightingale_shorts_storage_delete_own on storage.objects;
create policy nightingale_shorts_storage_delete_own on storage.objects
  for delete to authenticated using (
    bucket_id = 'nightingale-shorts' and (
      (storage.foldername(name))[1] = auth.uid()::text
      or exists (select 1 from public.role_assignments ra
        where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
    )
  );

-- Uploader identity is retained for the global-admin inventory.
alter table public.nightingale_shorts
  add column if not exists uploader_display_name text,
  add column if not exists uploader_role text check (uploader_role in (
    'independent_student', 'institutional_student', 'tutor', 'lecturer', 'global_admin'
  ));

-- Contributors can save clips without likes, comments or watch-history tracking.
create table if not exists public.nightingale_short_saves (
  short_id uuid not null references public.nightingale_shorts(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (short_id, user_id)
);
alter table public.nightingale_short_saves enable row level security;
drop policy if exists nightingale_short_saves_own_read on public.nightingale_short_saves;
create policy nightingale_short_saves_own_read on public.nightingale_short_saves
  for select to authenticated using (user_id = auth.uid());
drop policy if exists nightingale_short_saves_own_insert on public.nightingale_short_saves;
create policy nightingale_short_saves_own_insert on public.nightingale_short_saves
  for insert to authenticated with check (user_id = auth.uid());
drop policy if exists nightingale_short_saves_own_delete on public.nightingale_short_saves;
create policy nightingale_short_saves_own_delete on public.nightingale_short_saves
  for delete to authenticated using (user_id = auth.uid());
revoke all on public.nightingale_short_saves from anon;
grant select, insert, delete on public.nightingale_short_saves to authenticated;

-- Allow signed-in users to obtain signed URLs for approved public videos only.
drop policy if exists nightingale_shorts_storage_read_approved on storage.objects;
create policy nightingale_shorts_storage_read_approved on storage.objects
  for select to authenticated using (
    bucket_id = 'nightingale-shorts'
    and exists (
      select 1 from public.nightingale_shorts s
      where s.storage_path = name
        and s.moderation_status = 'approved'
        and s.visibility = 'public'
        and s.removed_at is null
    )
  );

-- Administrative edits and deletions are written to an immutable audit table.
create or replace function public.audit_nightingale_short_admin_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  is_global_admin boolean;
begin
  select exists (
    select 1 from public.role_assignments ra
    where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active'
  ) into is_global_admin;

  if tg_op = 'DELETE' then
    if is_global_admin then
      insert into public.nightingale_shorts_admin_audit
        (short_id, actor_id, action, reason, before_state)
      values (old.id, auth.uid(), 'remove', 'Removed by global administrator', to_jsonb(old));
    end if;
    return old;
  elsif tg_op = 'UPDATE' then
    if is_global_admin and (
      old.title is distinct from new.title
      or old.description is distinct from new.description
      or old.category is distinct from new.category
      or old.programme is distinct from new.programme
      or old.unit is distinct from new.unit
      or old.topic is distinct from new.topic
      or old.moderation_status is distinct from new.moderation_status
      or old.removed_at is distinct from new.removed_at
    ) then
      insert into public.nightingale_shorts_admin_audit
        (short_id, actor_id, action, reason, before_state, after_state)
      values (new.id, auth.uid(), 'edit', 'Updated by global administrator', to_jsonb(old), to_jsonb(new));
    end if;
    return new;
  end if;
  return null;
end;
$$;

drop trigger if exists nightingale_shorts_admin_audit_update on public.nightingale_shorts;
create trigger nightingale_shorts_admin_audit_update
  after update on public.nightingale_shorts
  for each row execute function public.audit_nightingale_short_admin_change();
drop trigger if exists nightingale_shorts_admin_audit_delete on public.nightingale_shorts;
create trigger nightingale_shorts_admin_audit_delete
  before delete on public.nightingale_shorts
  for each row execute function public.audit_nightingale_short_admin_change();

revoke all on public.nightingale_shorts from anon;
grant select, insert, update, delete on public.nightingale_shorts to authenticated;
grant all on public.nightingale_shorts to service_role;

drop policy if exists nightingale_shorts_admin_audit_read on public.nightingale_shorts_admin_audit;
create policy nightingale_shorts_admin_audit_read on public.nightingale_shorts_admin_audit
  for select to authenticated using (
    exists (select 1 from public.role_assignments ra
      where ra.user_id = auth.uid() and ra.role = 'global_admin' and ra.status = 'active')
  );
grant select on public.nightingale_shorts_admin_audit to authenticated;
