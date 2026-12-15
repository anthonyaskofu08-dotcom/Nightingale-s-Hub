alter table public.user_notifications drop constraint if exists user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check
  check(event_type in ('assignment_published','assignment_submitted','assignment_feedback','assessment_published','assessment_submitted','assessment_results','class_scheduled','class_cancelled','institution_announcement'));

create table if not exists public.institution_announcements (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  title text not null check(length(trim(title)) between 2 and 200),
  body text not null check(length(trim(body)) between 1 and 10000),
  audience text not null check(audience in ('students','staff','all')),
  status text not null default 'draft' check(status in ('draft','published')),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check((status='draft' and published_at is null) or (status='published' and published_at is not null))
);
create index if not exists institution_announcements_feed_idx on public.institution_announcements(institution_id,published_at desc) where status='published';
alter table public.institution_announcements enable row level security;
revoke all on public.institution_announcements from anon,authenticated;
grant select on public.institution_announcements to authenticated;
grant insert(institution_id,title,body,audience,created_by,updated_by) on public.institution_announcements to authenticated;
grant update(title,body,audience,status,updated_by) on public.institution_announcements to authenticated;

drop policy if exists institution_announcements_read_scoped on public.institution_announcements;
create policy institution_announcements_read_scoped on public.institution_announcements for select to authenticated using(
  public.is_global_admin() or public.is_active_institution_admin(institution_id) or (
    status='published' and exists(select 1 from public.institution_memberships im where im.user_id=auth.uid() and im.institution_id=institution_announcements.institution_id and im.status='active')
    and exists(select 1 from public.role_assignments ra where ra.user_id=auth.uid() and ra.institution_id=institution_announcements.institution_id and ra.status='active'
      and (audience='all' or (audience='students' and ra.role='institutional_student') or (audience='staff' and ra.role in ('tutor','lecturer','institution_admin'))))
  )
);
drop policy if exists institution_announcements_insert_admin on public.institution_announcements;
create policy institution_announcements_insert_admin on public.institution_announcements for insert to authenticated with check(
  public.is_active_institution_admin(institution_id) and created_by=auth.uid() and updated_by=auth.uid() and status='draft' and published_at is null
);
drop policy if exists institution_announcements_update_admin on public.institution_announcements;
create policy institution_announcements_update_admin on public.institution_announcements for update to authenticated
using(public.is_active_institution_admin(institution_id) and status='draft')
with check(public.is_active_institution_admin(institution_id) and updated_by=auth.uid()
  and ((status='draft' and published_at is null) or (status='published' and published_at is not null)));

create or replace function public.prepare_institution_announcement() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin
  new.updated_at:=now();
  if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then new.published_at:=now(); end if;
  return new;
end;
$$;
revoke all on function public.prepare_institution_announcement() from public,anon,authenticated;
drop trigger if exists prepare_institution_announcement on public.institution_announcements;
create trigger prepare_institution_announcement before insert or update on public.institution_announcements
for each row execute function public.prepare_institution_announcement();

create or replace function public.notify_institution_announcement() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select distinct ra.user_id,'institution-announcement:'||new.id||':'||ra.user_id,'institution_announcement',new.title,left(new.body,1200),'announcements',new.id
    from public.role_assignments ra join public.institution_memberships im on im.user_id=ra.user_id and im.institution_id=ra.institution_id
    where ra.institution_id=new.institution_id and ra.status='active' and im.status='active'
      and (new.audience='all' or (new.audience='students' and ra.role='institutional_student') or (new.audience='staff' and ra.role in ('tutor','lecturer','institution_admin')))
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_institution_announcement() from public,anon,authenticated;
drop trigger if exists notify_institution_announcement on public.institution_announcements;
create trigger notify_institution_announcement after insert or update of status on public.institution_announcements
for each row execute function public.notify_institution_announcement();

drop trigger if exists audit_institution_announcements on public.institution_announcements;
create trigger audit_institution_announcements after insert or update on public.institution_announcements
for each row execute function public.audit_academic_change();
