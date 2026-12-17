-- In-app LiveKit classrooms for independently scheduled lecturer classes.
-- Learners join from Timetable and Classroom after signing in with an invited email.

begin;

alter table public.independent_lecturer_classes
  drop constraint if exists independent_lecturer_classes_meeting_url_check;
alter table public.independent_lecturer_classes
  add constraint independent_lecturer_classes_meeting_url_check
  check (meeting_url = '' or meeting_url ~ '^https://meet[.]google[.]com/');

create or replace function private.can_access_independent_class(target_class uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth
as $$
  select auth.uid() is not null and exists (
    select 1
    from public.independent_lecturer_classes c
    where c.id = target_class
      and c.status in ('scheduled', 'cancelled')
      and (
        (
          c.owner_id = auth.uid()
          and exists (
            select 1
            from public.role_assignments r
            where r.user_id = auth.uid()
              and r.role = 'independent_lecturer'
              and r.institution_id is null
              and r.status = 'active'
          )
        )
        or (
          exists (
            select 1
            from unnest(c.invite_emails) invited(email)
            where lower(invited.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          )
          and exists (
            select 1
            from public.role_assignments r
            where r.user_id = auth.uid()
              and r.role in ('independent_student', 'institutional_student')
              and r.status = 'active'
          )
        )
      )
  );
$$;

revoke all on function private.can_access_independent_class(uuid)
  from public, anon, authenticated;
grant usage on schema private to authenticated;
grant execute on function private.can_access_independent_class(uuid)
  to authenticated;

drop policy if exists independent_lecturer_classes_read
  on public.independent_lecturer_classes;
create policy independent_lecturer_classes_read
  on public.independent_lecturer_classes
  for select
  to authenticated
  using (private.can_access_independent_class(id));

create table if not exists public.independent_class_messages (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.independent_lecturer_classes(id) on delete cascade,
  sender_id uuid not null references auth.users(id) on delete cascade,
  body text not null check (length(trim(body)) between 1 and 2000),
  created_at timestamptz not null default now(),
  edited_at timestamptz,
  deleted_at timestamptz
);
create index if not exists independent_class_messages_class_time_idx
  on public.independent_class_messages(class_id, created_at asc);
alter table public.independent_class_messages enable row level security;
grant all on public.independent_class_messages to service_role;
revoke all on public.independent_class_messages from public, anon, authenticated;
grant select, insert on public.independent_class_messages to authenticated;
grant update(body, edited_at, deleted_at) on public.independent_class_messages to authenticated;
create policy independent_class_messages_read
  on public.independent_class_messages
  for select
  to authenticated
  using (private.can_access_independent_class(class_id) and deleted_at is null);
create policy independent_class_messages_send
  on public.independent_class_messages
  for insert
  to authenticated
  with check (sender_id = auth.uid() and private.can_access_independent_class(class_id));
create policy independent_class_messages_edit_own
  on public.independent_class_messages
  for update
  to authenticated
  using (sender_id = auth.uid() and private.can_access_independent_class(class_id))
  with check (sender_id = auth.uid() and private.can_access_independent_class(class_id));

do $
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'independent_class_messages'
  ) then
    alter publication supabase_realtime add table public.independent_class_messages;
  end if;
end;
$;

create table if not exists public.independent_class_attendance (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.independent_lecturer_classes(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  participant_role text not null check (participant_role in ('student', 'lecturer')),
  joined_at timestamptz not null default now(),
  left_at timestamptz,
  duration_seconds integer not null default 0 check (duration_seconds >= 0),
  created_at timestamptz not null default now(),
  check (left_at is null or left_at >= joined_at)
);
create unique index if not exists independent_class_attendance_one_open
  on public.independent_class_attendance(class_id, user_id)
  where left_at is null;
create index if not exists independent_class_attendance_class_time_idx
  on public.independent_class_attendance(class_id, joined_at desc);
alter table public.independent_class_attendance enable row level security;
grant all on public.independent_class_attendance to service_role;
revoke all on public.independent_class_attendance from public, anon, authenticated;
grant select on public.independent_class_attendance to authenticated;
create policy independent_class_attendance_read
  on public.independent_class_attendance
  for select
  to authenticated
  using (
    user_id = auth.uid()
    or exists (
      select 1
      from public.independent_lecturer_classes c
      where c.id = independent_class_attendance.class_id
        and c.owner_id = auth.uid()
    )
  );

create or replace function public.get_independent_class_attendance(p_class_id uuid)
returns table (
  attendance_id uuid,
  user_id uuid,
  display_name text,
  participant_role text,
  joined_at timestamptz,
  left_at timestamptz,
  duration_seconds integer
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $
begin
  if not exists (
    select 1
    from public.independent_lecturer_classes c
    where c.id = p_class_id
      and c.owner_id = auth.uid()
      and exists (
        select 1
        from public.role_assignments r
        where r.user_id = auth.uid()
          and r.role = 'independent_lecturer'
          and r.institution_id is null
          and r.status = 'active'
      )
  ) then
    raise exception 'independent class owner access required';
  end if;

  return query
  select
    a.id,
    a.user_id,
    coalesce(nullif(trim(p.display_name), ''), 'Participant'),
    a.participant_role,
    a.joined_at,
    a.left_at,
    a.duration_seconds
  from public.independent_class_attendance a
  left join public.profiles p on p.id = a.user_id
  where a.class_id = p_class_id
  order by a.joined_at desc;
end;
$;

revoke all on function public.get_independent_class_attendance(uuid)
  from public, anon, authenticated;
grant execute on function public.get_independent_class_attendance(uuid)
  to authenticated;

commit;
