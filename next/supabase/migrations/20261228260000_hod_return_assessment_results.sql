-- HOD return-for-correction workflow for physical assessment mark sheets.
-- Tutors can revise returned marks and resubmit; every review action is auditable.

alter table public.assessments
  add column if not exists results_review_status text not null default 'not_submitted';

alter table public.assessments
  drop constraint if exists assessments_results_review_status_check;
alter table public.assessments
  add constraint assessments_results_review_status_check
  check (results_review_status in ('not_submitted','submitted','returned','published'));

update public.assessments a
set results_review_status = case
  when a.results_published_at is not null then 'published'
  when exists (select 1 from public.assessment_attempts x where x.assessment_id=a.id)
    and not exists (
      select 1 from public.assessment_attempts x
      where x.assessment_id=a.id and x.status in ('in_progress','needs_marking')
    ) then 'submitted'
  else 'not_submitted'
end;

create index if not exists assessments_results_review_queue_idx
  on public.assessments(institution_id,results_review_status,created_at desc)
  where results_published_at is null;

create or replace function public.return_assessment_results(p_assessment_id uuid,p_reason text)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  v_actor uuid := auth.uid();
  v_reason text := trim(coalesce(p_reason,''));
begin
  if v_actor is null then raise exception 'Sign in is required'; end if;
  if length(v_reason) not between 10 and 2000 then
    raise exception 'Provide a clear correction reason of at least 10 characters';
  end if;
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.delivery_mode<>'physical' or a.results_published_at is not null then
    raise exception 'This physical assessment is unavailable for return';
  end if;
  if not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m
      on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=v_actor and h.institution_id=a.institution_id
      and h.access_profile='head_of_department' and h.status='active'
      and (h.programme_id is null or h.programme_id=a.programme_id)
  ) then raise exception 'Only the assigned head of department can return these results'; end if;
  if a.results_review_status<>'submitted' then
    raise exception 'Only a submitted mark sheet can be returned';
  end if;
  if exists (
    select 1 from public.assessment_attempts x
    where x.assessment_id=a.id and x.status not in ('submitted','marked')
  ) then raise exception 'All student marks must be complete before review'; end if;

  update public.assessments set results_review_status='returned' where id=a.id;
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(a.id,v_actor,'results_returned_for_correction',
    jsonb_build_object('reason',v_reason,'delivery_mode',a.delivery_mode));
end;
$$;
revoke all on function public.return_assessment_results(uuid,text) from public,anon;
grant execute on function public.return_assessment_results(uuid,text) to authenticated;

create or replace function public.get_my_returned_assessment_feedback(p_assessment_id uuid)
returns text language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare v_reason text;
begin
  if auth.uid() is null or not exists (
    select 1 from public.assessments a
    where a.id=p_assessment_id and a.created_by=auth.uid()
      and a.delivery_mode='physical' and a.results_published_at is null
      and a.results_review_status='returned'
  ) then raise exception 'Returned assessment access denied'; end if;
  select e.details->>'reason' into v_reason
  from public.assessment_audit_events e
  where e.assessment_id=p_assessment_id
    and e.event_type='results_returned_for_correction'
  order by e.created_at desc,e.id desc limit 1;
  return v_reason;
end;
$$;
revoke all on function public.get_my_returned_assessment_feedback(uuid) from public,anon;
grant execute on function public.get_my_returned_assessment_feedback(uuid) to authenticated;

create or replace function public.save_physical_assessment_marks(p_assessment_id uuid,p_marks jsonb)
returns void language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  v_actor uuid := auth.uid();
  v_expected integer;
  v_received integer;
  v_was_returned boolean;
  v_incomplete integer;
begin
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.delivery_mode<>'physical' or a.created_by<>v_actor or a.results_published_at is not null then
    raise exception 'Physical assessment access denied';
  end if;
  if not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=v_actor and la.unit_offering_id=a.unit_offering_id
      and la.institution_id=a.institution_id and la.status='active'
  ) or not (
    public.is_active_academic_member(v_actor,a.institution_id,'tutor')
    or public.is_active_academic_member(v_actor,a.institution_id,'lecturer')
  ) then raise exception 'Your active teaching allocation is required'; end if;
  if p_marks is null or jsonb_typeof(p_marks)<>'array' then
    raise exception 'Marks must be supplied as a list';
  end if;
  v_was_returned := a.results_review_status='returned';

  select count(*) into v_expected from public.assessment_attempts where assessment_id=a.id;
  select count(*) into v_received from jsonb_to_recordset(p_marks) as m(
    student_id uuid, marks numeric, result_status text, feedback text
  );
  if v_received<>v_expected then raise exception 'Include every student in the allocated class roster'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    )
    where student_id is null or result_status is null
      or result_status not in ('present','absent','exempt','incomplete')
      or (result_status='present' and (marks is null or marks<0 or marks>a.total_marks))
      or (result_status<>'present' and marks is not null and marks<0)
  ) then raise exception 'One or more marks or result statuses are invalid'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    ) group by student_id having count(*)>1
  ) then raise exception 'The import contains duplicate students'; end if;
  if exists (
    select 1 from jsonb_to_recordset(p_marks) as m(
      student_id uuid, marks numeric, result_status text, feedback text
    )
    where not exists (
      select 1 from public.assessment_attempts x
      where x.assessment_id=a.id and x.student_id=m.student_id
    )
  ) then raise exception 'The marks list contains a student outside this class'; end if;

  update public.assessment_attempts x
  set manual_score=case when m.result_status='present' then m.marks
                        when m.result_status='absent' then 0 else null end,
      result_status=m.result_status,
      feedback=left(coalesce(m.feedback,''),4000),
      submitted_at=case when m.result_status='incomplete' then null else coalesce(x.submitted_at,now()) end,
      status=case when m.result_status='incomplete' then 'needs_marking' else 'marked' end
  from jsonb_to_recordset(p_marks) as m(
    student_id uuid, marks numeric, result_status text, feedback text
  )
  where x.assessment_id=a.id and x.student_id=m.student_id;

  select count(*) into v_incomplete from public.assessment_attempts
  where assessment_id=a.id and status in ('in_progress','needs_marking');

  update public.assessments
  set results_review_status=case when v_incomplete=0 then 'submitted' when v_was_returned then 'returned' else 'not_submitted' end
  where id=a.id;

  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(a.id,v_actor,'physical_marks_saved',
    jsonb_build_object('students',v_received,'incomplete',v_incomplete));
  if v_was_returned and v_incomplete=0 then
    insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
    values(a.id,v_actor,'results_resubmitted',jsonb_build_object('students',v_received));
  end if;
end;
$$;
revoke all on function public.save_physical_assessment_marks(uuid,jsonb) from public,anon;
grant execute on function public.save_physical_assessment_marks(uuid,jsonb) to authenticated;

create or replace function public.list_hod_pending_assessments(p_institution_id uuid)
returns table(
  assessment_id uuid,title text,unit_name text,assessment_type text,delivery_mode text,
  programme_id uuid,programme_name text,academic_year text,semester text,
  total_marks numeric,student_count bigint,submitted_at timestamptz
)
language plpgsql security definer
set search_path = pg_catalog, public, auth
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.institution_staff_access h
    join public.institution_memberships m
      on m.user_id=h.user_id and m.institution_id=h.institution_id and m.status='active'
    where h.user_id=auth.uid() and h.institution_id=p_institution_id
      and h.access_profile='head_of_department' and h.status='active'
  ) then raise exception 'Head of department access is required'; end if;

  return query
  select a.id,a.title,a.unit_name,a.assessment_type,a.delivery_mode,a.programme_id,p.name,
    a.academic_year,a.semester,a.total_marks,count(x.id),max(x.created_at)
  from public.assessments a
  join public.programmes p on p.id=a.programme_id
  join public.assessment_attempts x on x.assessment_id=a.id
  where a.institution_id=p_institution_id
    and a.results_published_at is null
    and a.status in ('published','scheduled','suspended','closed')
    and (a.delivery_mode<>'physical' or a.results_review_status='submitted')
    and (a.delivery_mode<>'physical' or not exists (
      select 1 from public.assessment_attempts incomplete
      where incomplete.assessment_id=a.id
        and incomplete.status in ('in_progress','needs_marking')
    ))
    and exists (
      select 1 from public.institution_staff_access h
      where h.user_id=auth.uid() and h.institution_id=a.institution_id
        and h.access_profile='head_of_department' and h.status='active'
        and (h.programme_id is null or h.programme_id=a.programme_id)
    )
  group by a.id,p.name
  order by max(x.created_at) desc;
end;
$$;
revoke all on function public.list_hod_pending_assessments(uuid) from public,anon;
grant execute on function public.list_hod_pending_assessments(uuid) to authenticated;

create or replace function public.guard_physical_assessment_publication()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if old.results_published_at is null and new.results_published_at is not null
     and new.delivery_mode='physical' and old.results_review_status<>'submitted' then
    raise exception 'Only a submitted physical mark sheet can be published';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_physical_assessment_publication on public.assessments;
create trigger guard_physical_assessment_publication
before update of results_published_at on public.assessments
for each row execute function public.guard_physical_assessment_publication();

create or replace function public.mark_assessment_results_review_published()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if old.results_published_at is null and new.results_published_at is not null then
    update public.assessments set results_review_status='published'
    where id=new.id and results_review_status<>'published';
  end if;
  return new;
end;
$$;

drop trigger if exists mark_assessment_results_review_published on public.assessments;
create trigger mark_assessment_results_review_published
after update of results_published_at on public.assessments
for each row execute function public.mark_assessment_results_review_published();

revoke all on function public.guard_physical_assessment_publication() from public,anon;
revoke all on function public.mark_assessment_results_review_published() from public,anon;
