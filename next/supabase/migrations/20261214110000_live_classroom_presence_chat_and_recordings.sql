-- Secure live-classroom attendance, chat and recording metadata.
create or replace function public.can_access_live_class_session(target_session uuid)
returns boolean language sql stable security definer set search_path=pg_catalog,public as $$
  select auth.uid() is not null and exists (
    select 1 from public.institution_class_sessions s
    where s.id=target_session and s.status='scheduled'
      and (
        public.is_global_admin()
        or public.is_active_institution_admin(s.institution_id)
        or exists (
          select 1 from public.lecturer_unit_allocations la
          join public.institution_memberships im on im.institution_id=s.institution_id and im.user_id=la.lecturer_id and im.status='active'
          join public.role_assignments ra on ra.user_id=la.lecturer_id and ra.institution_id=s.institution_id and ra.role in ('lecturer','tutor') and ra.status='active'
          where la.unit_offering_id=s.unit_offering_id and la.lecturer_id=auth.uid() and la.status='active'
        )
        or exists (
          select 1 from public.student_unit_enrolments se
          join public.institution_memberships im on im.institution_id=s.institution_id and im.user_id=se.student_id and im.status='active'
          join public.role_assignments ra on ra.user_id=se.student_id and ra.institution_id=s.institution_id and ra.role='institutional_student' and ra.status='active'
          where se.unit_offering_id=s.unit_offering_id and se.student_id=auth.uid() and se.status='enrolled'
        )
      )
  );
$$;
revoke all on function public.can_access_live_class_session(uuid) from public,anon;
grant execute on function public.can_access_live_class_session(uuid) to authenticated;

create table if not exists public.institution_class_messages (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.institution_class_sessions(id) on delete cascade,
  institution_id uuid not null references public.institutions(id),
  sender_id uuid not null references auth.users(id),
  body text not null check(length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists class_messages_session_time_idx on public.institution_class_messages(session_id,created_at desc);
alter table public.institution_class_messages enable row level security;
revoke all on public.institution_class_messages from public,anon,authenticated;
grant select,insert on public.institution_class_messages to authenticated;
grant update(body,edited_at,deleted_at) on public.institution_class_messages to authenticated;
create policy class_messages_read on public.institution_class_messages for select to authenticated
  using(public.can_access_live_class_session(session_id));
create policy class_messages_send on public.institution_class_messages for insert to authenticated
  with check(sender_id=auth.uid() and public.can_access_live_class_session(session_id)
    and exists(select 1 from public.institution_class_sessions s
      where s.id=institution_class_messages.session_id and s.institution_id=institution_class_messages.institution_id));
create policy class_messages_edit_own on public.institution_class_messages for update to authenticated
  using(sender_id=auth.uid() and public.can_access_live_class_session(session_id))
  with check(sender_id=auth.uid() and public.can_access_live_class_session(session_id)
    and sender_id=auth.uid());

create table if not exists public.institution_class_attendance (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.institution_class_sessions(id) on delete cascade,
  institution_id uuid not null references public.institutions(id),
  user_id uuid not null references auth.users(id),
  participant_role text not null check(participant_role in ('student','lecturer','tutor','institution_admin','global_admin')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  duration_seconds integer not null default 0 check(duration_seconds>=0),
  created_at timestamptz not null default now(),
  check(left_at is null or left_at>=joined_at)
);
create unique index if not exists class_attendance_one_open_session on public.institution_class_attendance(session_id,user_id) where left_at is null;
create index if not exists class_attendance_session_idx on public.institution_class_attendance(session_id,joined_at);
alter table public.institution_class_attendance enable row level security;
revoke all on public.institution_class_attendance from public,anon,authenticated;
grant select on public.institution_class_attendance to authenticated;
create policy class_attendance_read on public.institution_class_attendance for select to authenticated
  using(user_id=auth.uid() or public.can_manage_class_session(
    (select s.unit_offering_id from public.institution_class_sessions s where s.id=institution_class_attendance.session_id),
    institution_id
  ));

create or replace function public.start_classroom_attendance(p_session_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare session_row public.institution_class_sessions%rowtype; participant_role text; attendance_id uuid;
begin
  select * into session_row from public.institution_class_sessions where id=p_session_id and status='scheduled' for share;
  if not found or not public.can_access_live_class_session(p_session_id) then raise exception 'Authorised class session access required'; end if;
  select case
    when public.is_global_admin() then 'global_admin'
    when public.is_active_institution_admin(session_row.institution_id) then 'institution_admin'
    when exists(select 1 from public.role_assignments r where r.user_id=auth.uid() and r.institution_id=session_row.institution_id and r.role='tutor' and r.status='active') then 'tutor'
    when exists(select 1 from public.lecturer_unit_allocations a where a.unit_offering_id=session_row.unit_offering_id and a.lecturer_id=auth.uid() and a.status='active') then 'lecturer'
    else 'student' end into participant_role;
  insert into public.institution_class_attendance(session_id,institution_id,user_id,participant_role)
    values(p_session_id,session_row.institution_id,auth.uid(),participant_role)
    on conflict(session_id,user_id) where left_at is null do nothing;
  select id into attendance_id from public.institution_class_attendance where session_id=p_session_id and user_id=auth.uid() and left_at is null;
  return attendance_id;
end;
$$;
revoke all on function public.start_classroom_attendance(uuid) from public,anon;
grant execute on function public.start_classroom_attendance(uuid) to authenticated;

create or replace function public.end_classroom_attendance(p_session_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  update public.institution_class_attendance
    set left_at=greatest(joined_at,now()), duration_seconds=greatest(0,extract(epoch from (now()-joined_at))::integer)
    where session_id=p_session_id and user_id=auth.uid() and left_at is null;
  if not found then raise exception 'No open attendance record exists for this class'; end if;
end;
$$;
revoke all on function public.end_classroom_attendance(uuid) from public,anon;
grant execute on function public.end_classroom_attendance(uuid) to authenticated;

create table if not exists public.institution_class_recordings (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.institution_class_sessions(id) on delete cascade,
  institution_id uuid not null references public.institutions(id),
  requested_by uuid not null references auth.users(id),
  status text not null default 'requested' check(status in ('requested','recording','processing','ready','failed','deleted')),
  storage_path text,
  provider_egress_id text unique,
  started_at timestamptz,
  ended_at timestamptz,
  duration_seconds integer,
  failure_reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check(duration_seconds is null or duration_seconds>=0)
);
create index if not exists class_recordings_session_idx on public.institution_class_recordings(session_id,created_at desc);
alter table public.institution_class_recordings enable row level security;
revoke all on public.institution_class_recordings from public,anon,authenticated;
grant select on public.institution_class_recordings to authenticated;
create policy class_recordings_read on public.institution_class_recordings for select to authenticated
  using(public.can_access_live_class_session(session_id));
grant all on public.institution_class_messages,public.institution_class_attendance,public.institution_class_recordings to service_role;

do $$
begin
  if exists(select 1 from pg_publication where pubname='supabase_realtime') then
    begin alter publication supabase_realtime add table public.institution_class_messages;
    exception when duplicate_object then null; end;
  end if;
end $$;


create or replace function public.get_class_session_attendance(p_session_id uuid)
returns table(attendance_id uuid,user_id uuid,display_name text,participant_role text,joined_at timestamptz,left_at timestamptz,duration_seconds integer)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
declare s public.institution_class_sessions%rowtype;
begin
  select * into s from public.institution_class_sessions where id=p_session_id;
  if not found or not public.can_manage_class_session(s.unit_offering_id,s.institution_id) then
    raise exception 'Authorised teaching or institution administration access required';
  end if;
  return query
    select a.id,a.user_id,coalesce(nullif(trim(p.display_name),''),a.user_id::text),
      a.participant_role,a.joined_at,a.left_at,
      case when a.left_at is null then greatest(a.duration_seconds,extract(epoch from (now()-a.joined_at))::integer) else a.duration_seconds end
    from public.institution_class_attendance a
    left join public.profiles p on p.id=a.user_id
    where a.session_id=p_session_id order by a.joined_at;
end;
$$;
revoke all on function public.get_class_session_attendance(uuid) from public,anon;
grant execute on function public.get_class_session_attendance(uuid) to authenticated;
