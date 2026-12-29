-- Flexible weekly timetable editor and secure publication workflow.
-- Prepared for review only. This migration is not applied to the hosted database.

alter table public.institution_academic_terms
  add constraint institution_academic_terms_id_institution_unique unique (id,institution_id);

create table if not exists public.institution_weekly_timetables (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id) on delete cascade,
  programme_id uuid not null references public.programmes(id) on delete restrict,
  academic_term_id uuid not null references public.institution_academic_terms(id) on delete restrict,
  title text not null default 'Department timetable' check (length(trim(title)) between 3 and 160),
  days jsonb not null default '["Monday","Tuesday","Wednesday","Thursday","Friday"]'::jsonb
    check (jsonb_typeof(days)='array'),
  periods jsonb not null default '[]'::jsonb check (jsonb_typeof(periods)='array'),
  entries jsonb not null default '[]'::jsonb check (jsonb_typeof(entries)='array'),
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  published_by uuid references auth.users(id) on delete restrict,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id,institution_id),
  constraint institution_weekly_timetables_term_institution_fk
    foreign key (academic_term_id,institution_id)
    references public.institution_academic_terms(id,institution_id)
    on delete restrict
);
create index if not exists institution_weekly_timetables_scope_idx
  on public.institution_weekly_timetables(institution_id,programme_id,academic_term_id,status);
create index if not exists institution_weekly_timetables_author_idx
  on public.institution_weekly_timetables(created_by,institution_id);
create unique index if not exists institution_weekly_timetables_one_published_idx
  on public.institution_weekly_timetables(institution_id,programme_id,academic_term_id)
  where status='published';

alter table public.institution_weekly_timetables enable row level security;
revoke all on public.institution_weekly_timetables from public,anon,authenticated;
grant select on public.institution_weekly_timetables to authenticated;

-- HODs are restricted to their assigned programme. Tutors/lecturers need an active
-- allocation within the exact programme and term before creating or editing a draft.
create or replace function private.can_manage_institution_timetable(
  target_institution uuid,target_programme uuid,target_term uuid
) returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select (select auth.uid()) is not null and (
    public.is_active_institution_admin(target_institution)
    or exists (
      select 1
      from public.institution_staff_access h
      join public.institution_memberships m
        on m.institution_id=h.institution_id and m.user_id=h.user_id and m.status='active'
      join public.role_assignments r
        on r.institution_id=h.institution_id and r.user_id=h.user_id
       and r.role in ('tutor','lecturer') and r.status='active'
      where h.user_id=(select auth.uid()) and h.institution_id=target_institution
        and h.access_profile='head_of_department' and h.status='active'
        and h.programme_id=target_programme
    )
    or exists (
      select 1
      from public.institution_memberships m
      join public.role_assignments r
        on r.institution_id=m.institution_id and r.user_id=m.user_id
       and r.role in ('tutor','lecturer') and r.status='active'
      join public.lecturer_unit_allocations la
        on la.institution_id=m.institution_id and la.lecturer_id=m.user_id and la.status='active'
      join public.institution_unit_offerings o
        on o.id=la.unit_offering_id and o.institution_id=la.institution_id
       and o.programme_id=target_programme and o.academic_term_id=target_term and o.status='active'
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution and m.status='active'
    )
  );
$function$;
revoke all on function private.can_manage_institution_timetable(uuid,uuid,uuid) from public,anon;
grant execute on function private.can_manage_institution_timetable(uuid,uuid,uuid) to authenticated;

create or replace function private.can_publish_institution_timetable(
  target_institution uuid,target_programme uuid
) returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select (select auth.uid()) is not null and (
    public.is_active_institution_admin(target_institution)
    or exists (
      select 1
      from public.institution_staff_access h
      join public.institution_memberships m
        on m.institution_id=h.institution_id and m.user_id=h.user_id and m.status='active'
      join public.role_assignments r
        on r.institution_id=h.institution_id and r.user_id=h.user_id
       and r.role in ('tutor','lecturer') and r.status='active'
      where h.user_id=(select auth.uid()) and h.institution_id=target_institution
        and h.access_profile='head_of_department' and h.status='active'
        and h.programme_id=target_programme
    )
  );
$function$;
revoke all on function private.can_publish_institution_timetable(uuid,uuid) from public,anon;
grant execute on function private.can_publish_institution_timetable(uuid,uuid) to authenticated;

create or replace function private.can_read_institution_timetable(
  target_institution uuid,target_programme uuid,target_term uuid
) returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select (select auth.uid()) is not null and (
    public.is_global_admin()
    or public.is_active_institution_admin(target_institution)
    or private.has_institution_permission(target_institution,'academics.read')
    or exists (
      select 1 from public.institution_staff_access h
      join public.institution_memberships m
        on m.institution_id=h.institution_id and m.user_id=h.user_id and m.status='active'
      join public.role_assignments r
        on r.institution_id=h.institution_id and r.user_id=h.user_id
       and r.role in ('tutor','lecturer') and r.status='active'
      where h.user_id=(select auth.uid()) and h.institution_id=target_institution
        and h.access_profile='head_of_department' and h.status='active'
        and h.programme_id=target_programme
    )
    or exists (
      select 1
      from public.institution_memberships m
      join public.role_assignments r
        on r.institution_id=m.institution_id and r.user_id=m.user_id
       and r.role in ('tutor','lecturer') and r.status='active'
      join public.lecturer_unit_allocations la
        on la.institution_id=m.institution_id and la.lecturer_id=m.user_id and la.status='active'
      join public.institution_unit_offerings o
        on o.id=la.unit_offering_id and o.institution_id=la.institution_id
       and o.programme_id=target_programme and o.academic_term_id=target_term and o.status='active'
      where m.user_id=(select auth.uid()) and m.institution_id=target_institution and m.status='active'
    )
    or exists (
      select 1
      from public.student_unit_enrolments se
      join public.institution_unit_offerings o
        on o.id=se.unit_offering_id and o.institution_id=se.institution_id
      where se.student_id=(select auth.uid()) and se.institution_id=target_institution
        and se.status='enrolled' and o.programme_id=target_programme
        and o.academic_term_id=target_term and o.status='active'
    )
  );
$function$;
revoke all on function private.can_read_institution_timetable(uuid,uuid,uuid) from public,anon;
grant execute on function private.can_read_institution_timetable(uuid,uuid,uuid) to authenticated;

drop policy if exists institution_weekly_timetables_read on public.institution_weekly_timetables;
create policy institution_weekly_timetables_read
  on public.institution_weekly_timetables for select to authenticated
  using (
    private.can_read_institution_timetable(institution_id,programme_id,academic_term_id)
    and (status='published' or created_by=(select auth.uid())
      or private.can_publish_institution_timetable(institution_id,programme_id)
      or public.is_active_institution_admin(institution_id))
  );

-- Draft writes go through this RPC so JSON grid shape, period ordering, merged-cell
-- boundaries and unit-allocation scope are checked server-side.
create or replace function public.save_institution_weekly_timetable_draft(
  p_timetable_id uuid,
  p_institution_id uuid,
  p_programme_id uuid,
  p_academic_term_id uuid,
  p_title text,
  p_days jsonb,
  p_periods jsonb,
  p_entries jsonb
) returns uuid
language plpgsql security definer
set search_path=pg_catalog,public,auth,private
as $function$
declare
  actor uuid := (select auth.uid());
  saved_id uuid;
  period_item jsonb;
  entry_item jsonb;
  period_count integer;
  day_count integer;
  day_index integer;
  period_index integer;
  span_count integer;
  previous_end time;
  current_start time;
  current_end time;
  entry_offering uuid;
  existing_entry jsonb;
begin
  if actor is null then raise exception 'Sign in to save a timetable'; end if;
  if length(trim(coalesce(p_title,''))) not between 3 and 160 then raise exception 'Enter a timetable title'; end if;
  if jsonb_typeof(p_days)<>'array' or jsonb_array_length(p_days) not between 1 and 7 then
    raise exception 'A timetable must have between one and seven days';
  end if;
  if jsonb_typeof(p_periods)<>'array' or jsonb_array_length(p_periods) not between 1 and 16 then
    raise exception 'A timetable must have between one and sixteen time intervals';
  end if;
  if jsonb_typeof(p_entries)<>'array' or jsonb_array_length(p_entries)>300 then
    raise exception 'The timetable entries are invalid';
  end if;
  day_count:=jsonb_array_length(p_days);
  period_count:=jsonb_array_length(p_periods);
  if exists(select 1 from jsonb_array_elements(p_days) d where jsonb_typeof(d)<>'string' or length(trim(d#>>'{}')) not between 2 and 24) then
    raise exception 'Each day needs a valid label';
  end if;

  previous_end:=null;
  for period_item in select value from jsonb_array_elements(p_periods)
  loop
    if coalesce(period_item->>'start','') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$'
      or coalesce(period_item->>'end','') !~ '^(?:[01][0-9]|2[0-3]):[0-5][0-9]$' then
      raise exception 'Enter each time interval in HH:MM format';
    end if;
    current_start:=(period_item->>'start')::time;
    current_end:=(period_item->>'end')::time;
    if current_end<=current_start or (previous_end is not null and current_start<previous_end) then
      raise exception 'Time intervals must be ordered and must not overlap';
    end if;
    previous_end:=current_end;
  end loop;

  for entry_item in select value from jsonb_array_elements(p_entries)
  loop
    if coalesce(entry_item->>'dayIndex','') !~ '^[0-6]$'
      or coalesce(entry_item->>'periodIndex','') !~ '^(?:[0-9]|1[0-5])$'
      or coalesce(entry_item->>'span','') !~ '^(?:[1-9]|1[0-6])$' then
      raise exception 'A timetable cell has an invalid position or merged span';
    end if;
    day_index:=(entry_item->>'dayIndex')::integer;
    period_index:=(entry_item->>'periodIndex')::integer;
    span_count:=(entry_item->>'span')::integer;
    if day_index>=day_count or period_index>=period_count or period_index+span_count>period_count then
      raise exception 'A timetable cell extends beyond the grid';
    end if;
    if length(trim(coalesce(entry_item->>'title','')))>160
      or length(trim(coalesce(entry_item->>'classGroup','')))>100 then
      raise exception 'A timetable cell contains text that is too long';
    end if;
    entry_offering:=nullif(entry_item->>'unitOfferingId','')::uuid;
    if entry_offering is null
      and not public.is_active_institution_admin(p_institution_id)
      and not exists(select 1 from public.institution_staff_access h where h.user_id=actor and h.institution_id=p_institution_id and h.access_profile='head_of_department' and h.programme_id=p_programme_id and h.status='active')
      and (length(trim(coalesce(entry_item->>'title',''))) > 0 or length(trim(coalesce(entry_item->>'classGroup',''))) > 0) then
      raise exception 'Select one of your allocated unit offerings for each teaching activity';
    end if;
    if entry_offering is not null and not exists(
      select 1 from public.institution_unit_offerings o
      where o.id=entry_offering and o.institution_id=p_institution_id
        and o.programme_id=p_programme_id and o.academic_term_id=p_academic_term_id and o.status='active'
        and (
          public.is_active_institution_admin(p_institution_id)
          or exists(select 1 from public.institution_staff_access h
            where h.user_id=actor and h.institution_id=p_institution_id and h.access_profile='head_of_department'
              and h.programme_id=p_programme_id and h.status='active')
          or exists(select 1 from public.lecturer_unit_allocations la
            where la.institution_id=p_institution_id and la.unit_offering_id=entry_offering
              and la.lecturer_id=actor and la.status='active')
        )
    ) then raise exception 'Choose a unit offering assigned to you in this programme and term'; end if;

    for existing_entry in select value from jsonb_array_elements(p_entries)
    loop
      if existing_entry is distinct from entry_item
        and (existing_entry->>'dayIndex')=entry_item->>'dayIndex'
        and coalesce(existing_entry->>'periodIndex','') ~ '^[0-9]+$'
        and coalesce(existing_entry->>'span','') ~ '^[0-9]+$' then
        if (existing_entry->>'periodIndex')::integer < period_index+span_count
          and period_index < (existing_entry->>'periodIndex')::integer+(existing_entry->>'span')::integer then
          raise exception 'Timetable cells on the same day cannot overlap';
        end if;
      end if;
    end loop;
  end loop;

  if not private.can_manage_institution_timetable(p_institution_id,p_programme_id,p_academic_term_id) then
    raise exception 'You are not authorised to create or edit a timetable for this programme';
  end if;
  if not exists(select 1 from public.institution_programme_offerings x
    where x.institution_id=p_institution_id and x.programme_id=p_programme_id and x.status='active')
    or not exists(select 1 from public.institution_academic_terms t
    where t.id=p_academic_term_id and t.institution_id=p_institution_id) then
    raise exception 'Choose an active programme and an academic term belonging to this institution';
  end if;

  if p_timetable_id is null then
    insert into public.institution_weekly_timetables(
      institution_id,programme_id,academic_term_id,title,days,periods,entries,created_by,updated_by
    ) values(p_institution_id,p_programme_id,p_academic_term_id,trim(p_title),p_days,p_periods,p_entries,actor,actor)
    returning id into saved_id;
  else
    update public.institution_weekly_timetables
    set title=trim(p_title),days=p_days,periods=p_periods,entries=p_entries,
        updated_by=actor,updated_at=now()
    where id=p_timetable_id and institution_id=p_institution_id
      and programme_id=p_programme_id and academic_term_id=p_academic_term_id
      and status='draft'
      and (created_by=actor or private.can_publish_institution_timetable(institution_id,programme_id))
    returning id into saved_id;
    if saved_id is null then raise exception 'This draft is no longer editable by your account'; end if;
  end if;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(actor,p_institution_id,case when p_timetable_id is null then 'institution_weekly_timetable_draft_created' else 'institution_weekly_timetable_draft_updated' end,
    'institution_weekly_timetables',saved_id::text,jsonb_build_object('programme_id',p_programme_id,'academic_term_id',p_academic_term_id));
  return saved_id;
end;
$function$;
revoke all on function public.save_institution_weekly_timetable_draft(uuid,uuid,uuid,uuid,text,jsonb,jsonb,jsonb) from public,anon;
grant execute on function public.save_institution_weekly_timetable_draft(uuid,uuid,uuid,uuid,text,jsonb,jsonb,jsonb) to authenticated;

create or replace function public.publish_institution_weekly_timetable(p_timetable_id uuid)
returns void
language plpgsql security definer
set search_path=pg_catalog,public,auth,private
as $function$
declare item public.institution_weekly_timetables%rowtype;
begin
  select * into item from public.institution_weekly_timetables where id=p_timetable_id for update;
  if not found or not private.can_publish_institution_timetable(item.institution_id,item.programme_id) then
    raise exception 'Only the School Administrator or assigned Head of Department can publish this timetable';
  end if;
  if item.status<>'draft' then raise exception 'Only a saved draft can be published'; end if;
  if jsonb_array_length(item.entries)=0 then raise exception 'Add at least one timetable entry before publishing'; end if;
  update public.institution_weekly_timetables
  set status='archived',updated_at=now(),updated_by=(select auth.uid())
  where institution_id=item.institution_id and programme_id=item.programme_id
    and academic_term_id=item.academic_term_id and status='published' and id<>p_timetable_id;
  update public.institution_weekly_timetables
  set status='published',published_by=(select auth.uid()),published_at=now(),updated_at=now(),updated_by=(select auth.uid())
  where id=p_timetable_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values((select auth.uid()),item.institution_id,'institution_weekly_timetable_published',
    'institution_weekly_timetables',p_timetable_id::text,jsonb_build_object('programme_id',item.programme_id,'academic_term_id',item.academic_term_id));
end;
$function$;
revoke all on function public.publish_institution_weekly_timetable(uuid) from public,anon;
grant execute on function public.publish_institution_weekly_timetable(uuid) to authenticated;

-- Remove the obsolete coordinator permission mapping. Existing historical appointment
-- rows are retained but active coordinator grants are revoked.
update public.institution_staff_access
set status='revoked',revoked_at=coalesce(revoked_at,now()),updated_at=now()
where access_profile='timetable_coordinator' and status='active';

create or replace function private.has_institution_permission(target_institution uuid, required_permission text)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select public.is_active_institution_admin(target_institution)
    or exists (
      select 1 from public.institution_staff_access a
      where a.user_id=(select auth.uid()) and a.institution_id=target_institution and a.status='active'
        and case a.access_profile
          when 'registrar' then required_permission=any(array['institution.read','students.read','students.manage','records.read','records.manage'])
          when 'principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'deputy_principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'head_of_department' then required_permission='institution.read'
          when 'examinations_officer' then required_permission=any(array['institution.read','assessments.read','assessments.manage','records.read','timetable.read'])
          when 'finance_officer' then required_permission=any(array['finance.view','finance.record','finance.reconcile'])
          when 'student_affairs_officer' then required_permission=any(array['institution.read','students.read','announcements.read','announcements.manage','notifications.read'])
          when 'matron' then required_permission=any(array['institution.read','hostels.read','hostels.manage'])
          when 'clinical_instructor' then required_permission=any(array['institution.read','academics.read','assessments.read'])
          when 'clinical_placement_coordinator' then required_permission=any(array['institution.read'])
          when 'skills_lab_instructor' then required_permission=any(array['institution.read','academics.read'])
          when 'research_coordinator' then required_permission=any(array['institution.read'])
          when 'quality_assurance_officer' then required_permission=any(array['institution.read'])
          when 'ict_technician' then required_permission=any(array['institution.read'])
          when 'librarian' then required_permission=any(array['institution.read','library.read','library.manage'])
          when 'procurement_officer' then required_permission=any(array['institution.read','procurement.read','procurement.manage'])
          when 'human_resources_officer' then required_permission=any(array['institution.read','staff.read','staff.manage'])
          when 'secretary' then required_permission=any(array['institution.read'])
          when 'stores_officer' then required_permission=any(array['institution.read','stores.manage'])
          when 'maintenance_officer' then required_permission=any(array['institution.read'])
          when 'security_officer' then required_permission=any(array['institution.read'])
          when 'groundskeeper' then required_permission=any(array['institution.read'])
          when 'driver' then required_permission=any(array['institution.read'])
          else false
        end
    );
$function$;

create or replace function private.has_institution_programme_permission(
  target_institution uuid,target_programme uuid,required_permission text
) returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select public.is_active_institution_admin(target_institution)
    or private.has_institution_permission(target_institution,required_permission)
    or exists(
      select 1 from public.institution_staff_access h
      join public.institution_memberships m on m.institution_id=h.institution_id and m.user_id=h.user_id and m.status='active'
      join public.role_assignments r on r.institution_id=h.institution_id and r.user_id=h.user_id and r.role in ('tutor','lecturer') and r.status='active'
      where h.user_id=(select auth.uid()) and h.institution_id=target_institution
        and h.access_profile='head_of_department' and h.status='active'
        and h.programme_id=target_programme
        and required_permission in ('academics.read','academics.manage','assessments.read','assessments.manage','timetable.read','timetable.manage')
    );
$function$;
revoke all on function private.has_institution_programme_permission(uuid,uuid,text) from public,anon;
grant execute on function private.has_institution_programme_permission(uuid,uuid,text) to authenticated;
