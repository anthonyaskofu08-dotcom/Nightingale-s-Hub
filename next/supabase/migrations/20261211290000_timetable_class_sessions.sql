create unique index if not exists institution_unit_offerings_id_institution_uniq on public.institution_unit_offerings(id,institution_id);
create table if not exists public.institution_class_sessions (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  unit_offering_id uuid not null references public.institution_unit_offerings(id),
  title text not null check(length(trim(title)) between 2 and 160),
  starts_at timestamptz not null,
  ends_at timestamptz not null,
  location text not null default '' check(length(location)<=200),
  meeting_url text not null default '' check(length(meeting_url)<=1000 and (meeting_url='' or meeting_url ~ '^https://')),
  notes text not null default '' check(length(notes)<=4000),
  status text not null default 'scheduled' check(status in ('scheduled','cancelled')),
  created_by uuid not null references auth.users(id),
  updated_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(ends_at>starts_at),
  foreign key(unit_offering_id,institution_id) references public.institution_unit_offerings(id,institution_id)
);
create index if not exists class_sessions_offering_time_idx on public.institution_class_sessions(unit_offering_id,starts_at) where status='scheduled';
alter table public.institution_class_sessions enable row level security;
revoke all on public.institution_class_sessions from anon,authenticated;
grant select on public.institution_class_sessions to authenticated;
grant insert(institution_id,unit_offering_id,title,starts_at,ends_at,location,meeting_url,notes,created_by,updated_by) on public.institution_class_sessions to authenticated;
grant update(title,starts_at,ends_at,location,meeting_url,notes,status,updated_by) on public.institution_class_sessions to authenticated;

create or replace function public.touch_class_session_updated_at() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin new.updated_at:=now(); return new; end;
$$;
revoke all on function public.touch_class_session_updated_at() from public,anon,authenticated;
drop trigger if exists touch_class_session_updated_at on public.institution_class_sessions;
create trigger touch_class_session_updated_at before update on public.institution_class_sessions
for each row execute function public.touch_class_session_updated_at();

create or replace function public.can_manage_class_session(target_offering uuid,target_institution uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select public.is_global_admin() or public.is_active_institution_admin(target_institution) or exists(
    select 1 from public.lecturer_unit_allocations la
    where la.unit_offering_id=target_offering and la.lecturer_id=auth.uid() and la.status='active'
      and (public.is_active_academic_member(auth.uid(),target_institution,'tutor') or public.is_active_academic_member(auth.uid(),target_institution,'lecturer'))
  );
$$;
revoke all on function public.can_manage_class_session(uuid,uuid) from public,anon;
grant execute on function public.can_manage_class_session(uuid,uuid) to authenticated;

drop policy if exists class_sessions_read_scoped on public.institution_class_sessions;
create policy class_sessions_read_scoped on public.institution_class_sessions for select to authenticated using(
  public.can_manage_class_session(unit_offering_id,institution_id) or exists(
    select 1 from public.student_unit_enrolments se where se.unit_offering_id=institution_class_sessions.unit_offering_id and se.student_id=auth.uid() and se.status='enrolled'
      and public.is_active_academic_member(auth.uid(),institution_class_sessions.institution_id,'institutional_student')
  )
);
drop policy if exists class_sessions_insert_scoped on public.institution_class_sessions;
create policy class_sessions_insert_scoped on public.institution_class_sessions for insert to authenticated with check(
  public.can_manage_class_session(unit_offering_id,institution_id) and created_by=auth.uid() and updated_by=auth.uid()
  and exists(select 1 from public.institution_unit_offerings o where o.id=institution_class_sessions.unit_offering_id and o.institution_id=institution_class_sessions.institution_id and o.status='active')
);
drop policy if exists class_sessions_update_scoped on public.institution_class_sessions;
create policy class_sessions_update_scoped on public.institution_class_sessions for update to authenticated
using(public.can_manage_class_session(unit_offering_id,institution_id))
with check(public.can_manage_class_session(unit_offering_id,institution_id) and updated_by=auth.uid()
  and exists(select 1 from public.institution_unit_offerings o where o.id=institution_class_sessions.unit_offering_id and o.institution_id=institution_class_sessions.institution_id));

drop trigger if exists audit_class_sessions on public.institution_class_sessions;
create trigger audit_class_sessions after insert or update on public.institution_class_sessions
for each row execute function public.audit_academic_change();
