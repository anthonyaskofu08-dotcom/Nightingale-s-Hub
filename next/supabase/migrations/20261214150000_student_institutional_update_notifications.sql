-- Keep student workspaces current when an institution changes records
-- that affect an individual learner or an enrolled unit.

alter table public.user_notifications
  drop constraint if exists user_notifications_event_type_check;
alter table public.user_notifications
  add constraint user_notifications_event_type_check
  check (event_type in (
    'assignment_published','assignment_updated','assignment_submitted','assignment_feedback',
    'assessment_published','assessment_updated','assessment_submitted','assessment_results',
    'class_scheduled','class_cancelled','class_updated','institution_announcement',
    'academic_record_updated','student_record_updated','unit_enrolment_changed',
    'fee_invoice_issued','fee_payment_verified'
  ));

create or replace function public.notify_class_session_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  kind text;
  event_suffix text;
  session_institution uuid;
  session_offering uuid;
  session_id uuid;
  session_title text;
  session_status text;
  session_updated_at timestamptz;
begin
  session_institution := new.institution_id;
  session_offering := new.unit_offering_id;
  session_id := new.id;
  session_title := new.title;
  session_status := new.status;
  session_updated_at := new.updated_at;

  if tg_op = 'INSERT' and new.status = 'scheduled' then
    kind := 'class_scheduled';
    event_suffix := 'scheduled:' || to_char(coalesce(new.created_at, now()), 'YYYYMMDDHH24MISSUS');
  elsif tg_op = 'UPDATE' and new.status = 'cancelled' and old.status is distinct from 'cancelled' then
    kind := 'class_cancelled';
    event_suffix := 'cancelled:' || to_char(coalesce(new.updated_at, now()), 'YYYYMMDDHH24MISSUS');
  elsif tg_op = 'UPDATE' and new.status = 'scheduled' and old.status = 'cancelled' then
    kind := 'class_scheduled';
    event_suffix := 'rescheduled:' || to_char(coalesce(new.updated_at, now()), 'YYYYMMDDHH24MISSUS');
  elsif tg_op = 'UPDATE' and new.status = 'scheduled' and (
    old.title is distinct from new.title or
    old.starts_at is distinct from new.starts_at or
    old.ends_at is distinct from new.ends_at or
    old.location is distinct from new.location or
    old.notes is distinct from new.notes
  ) then
    kind := 'class_updated';
    event_suffix := 'updated:' || to_char(coalesce(new.updated_at, now()), 'YYYYMMDDHH24MISSUS');
  else
    return new;
  end if;

  insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
  select se.student_id,
         'class-session:' || session_id || ':' || se.student_id || ':' || event_suffix,
         kind,
         session_title,
         case
           when kind = 'class_cancelled' then 'This class session was cancelled.'
           when kind = 'class_updated' then 'This class timetable entry changed. Review the updated session details.'
           else 'A class session is scheduled for your enrolled unit.'
         end,
         'timetable',
         session_id
  from public.student_unit_enrolments se
  where se.unit_offering_id = session_offering
    and se.status = 'enrolled'
    and exists (
      select 1
      from public.role_assignments ra
      join public.institution_memberships im
        on im.user_id = ra.user_id and im.institution_id = ra.institution_id
      where ra.user_id = se.student_id
        and ra.institution_id = session_institution
        and ra.role = 'institutional_student'
        and ra.status = 'active'
        and im.status = 'active'
    )
  on conflict (event_key) do nothing;

  return new;
end;
$$;

drop trigger if exists class_session_notifications on public.institution_class_sessions;
create trigger class_session_notifications
  after insert or update of status,title,starts_at,ends_at,location,notes
  on public.institution_class_sessions
  for each row
  execute function public.notify_class_session_change();
revoke all on function public.notify_class_session_change() from public,anon,authenticated;

create or replace function public.notify_student_academic_record_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.programme_id is not distinct from new.programme_id
     and old.learning_level_id is not distinct from new.learning_level_id
     and old.year_of_study is not distinct from new.year_of_study
     and old.institution_id is not distinct from new.institution_id
     and old.status is not distinct from new.status then
    return new;
  end if;

  insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
  values (
    new.user_id,
    'academic-record:' || new.id || ':' || to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
    'academic_record_updated',
    'Academic record updated',
    'Your institution updated your programme, academic level, year or enrolment status. Review your profile.',
    'profile',
    new.id
  )
  on conflict (event_key) do nothing;
  return new;
end;
$$;

drop trigger if exists student_academic_record_notifications on public.student_enrolments;
create trigger student_academic_record_notifications
  after update of programme_id,learning_level_id,year_of_study,institution_id,status
  on public.student_enrolments
  for each row
  execute function public.notify_student_academic_record_change();
revoke all on function public.notify_student_academic_record_change() from public,anon,authenticated;

create or replace function public.notify_student_institutional_record_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.account_type <> 'student'
     or new.account_user_id is null
     or new.verification_status <> 'verified'
     or (
       old.identifier is not distinct from new.identifier
       and old.current_data is not distinct from new.current_data
       and old.verified_data is not distinct from new.verified_data
       and old.verification_status is not distinct from new.verification_status
     ) then
    return new;
  end if;

  insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
  values (
    new.account_user_id,
    'student-record:' || new.id || ':' || to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
    'student_record_updated',
    'Student record updated',
    'Your institution updated your official student record. Review your profile for the latest details.',
    'profile',
    new.id
  )
  on conflict (event_key) do nothing;
  return new;
end;
$$;

drop trigger if exists student_institutional_record_notifications on public.institutional_records;
create trigger student_institutional_record_notifications
  after update of identifier,current_data,verified_data,verification_status
  on public.institutional_records
  for each row
  execute function public.notify_student_institutional_record_change();
revoke all on function public.notify_student_institutional_record_change() from public,anon,authenticated;

create or replace function public.notify_student_unit_enrolment_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_student uuid;
  target_unit uuid;
  target_status text;
  target_enrolment uuid;
  institution uuid;
begin
  if tg_op = 'DELETE' then
    target_student := old.student_id;
    target_unit := old.unit_offering_id;
    target_status := 'removed';
    target_enrolment := old.id;
  else
    target_student := new.student_id;
    target_unit := new.unit_offering_id;
    target_status := new.status;
    target_enrolment := new.id;
  end if;

  if tg_op = 'UPDATE'
     and old.unit_offering_id is not distinct from new.unit_offering_id
     and old.status is not distinct from new.status then
    return new;
  end if;

  select institution_id into institution
  from public.institution_unit_offerings
  where id = target_unit;

  insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
  select target_student,
         'unit-enrolment:' || target_enrolment || ':' || to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
         'unit_enrolment_changed',
         'Unit enrolment updated',
         'Your unit enrolment status is now ' || replace(target_status,'_',' ') || '. Review your timetable and class access.',
         'timetable',
         target_enrolment
  where institution is not null
    and exists (
      select 1 from public.role_assignments ra
      join public.institution_memberships im
        on im.user_id=ra.user_id and im.institution_id=ra.institution_id
      where ra.user_id=target_student
        and ra.institution_id=institution
        and ra.role='institutional_student'
        and ra.status='active'
        and im.status='active'
    )
  on conflict (event_key) do nothing;

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

drop trigger if exists student_unit_enrolment_notifications on public.student_unit_enrolments;
create trigger student_unit_enrolment_notifications
  after insert or update of status,unit_offering_id or delete
  on public.student_unit_enrolments
  for each row
  execute function public.notify_student_unit_enrolment_change();
revoke all on function public.notify_student_unit_enrolment_change() from public,anon,authenticated;

create or replace function public.notify_student_fee_invoice_issued()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'issued' and old.status is distinct from 'issued' then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    values (
      new.student_id,
      'fee-invoice:' || new.id || ':issued',
      'fee_invoice_issued',
      'School fee invoice issued',
      'Your institution issued a new fee invoice. Review your fee statement in My Profile.',
      'profile',
      new.id
    )
    on conflict (event_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists student_fee_invoice_notifications on public.institution_fee_invoices;
create trigger student_fee_invoice_notifications
  after update of status on public.institution_fee_invoices
  for each row
  execute function public.notify_student_fee_invoice_issued();
revoke all on function public.notify_student_fee_invoice_issued() from public,anon,authenticated;

create or replace function public.notify_student_fee_payment_verified()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status = 'verified' and old.status is distinct from 'verified' then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    values (
      new.student_id,
      'fee-payment:' || new.id || ':verified',
      'fee_payment_verified',
      'School fee payment recorded',
      'Your institution verified a fee payment. Review your updated balance and receipt in My Profile.',
      'profile',
      new.id
    )
    on conflict (event_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists student_fee_payment_notifications on public.institution_fee_payments;
create trigger student_fee_payment_notifications
  after update of status on public.institution_fee_payments
  for each row
  execute function public.notify_student_fee_payment_verified();
revoke all on function public.notify_student_fee_payment_verified() from public,anon,authenticated;


create or replace function public.notify_published_assignment_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status not in ('published','closed') or old.status not in ('published','closed') or (
    old.title is not distinct from new.title
    and old.subject_name is not distinct from new.subject_name
    and old.instructions is not distinct from new.instructions
    and old.year_of_study is not distinct from new.year_of_study
    and old.due_at is not distinct from new.due_at
    and old.allow_late_submissions is not distinct from new.allow_late_submissions
    and old.rubric is not distinct from new.rubric
    and old.attachment_path is not distinct from new.attachment_path
    and old.unit_offering_id is not distinct from new.unit_offering_id
    and old.programme_id is not distinct from new.programme_id
    and old.learning_level_id is not distinct from new.learning_level_id
    and old.status is not distinct from new.status
  ) then
    return new;
  end if;

  if new.unit_offering_id is not null then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select se.student_id,
      'assignment-updated:'||new.id||':'||se.student_id||':'||to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
      'assignment_updated',new.title,
      'An assignment you can access was updated. Review its latest instructions and due date.',
      'exams',new.id
    from public.student_unit_enrolments se
    where se.unit_offering_id=new.unit_offering_id and se.status='enrolled'
      and exists (
        select 1 from public.role_assignments ra
        join public.institution_memberships im on im.user_id=ra.user_id and im.institution_id=ra.institution_id
        where ra.user_id=se.student_id and ra.institution_id=new.institution_id
          and ra.role='institutional_student' and ra.status='active' and im.status='active'
      )
    on conflict(event_key) do nothing;
  else
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select e.user_id,
      'assignment-updated:'||new.id||':'||e.user_id||':'||to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
      'assignment_updated',new.title,
      'An assignment you can access was updated. Review its latest instructions and due date.',
      'exams',new.id
    from public.student_enrolments e
    where e.institution_id=new.institution_id and e.programme_id=new.programme_id
      and e.learning_level_id=new.learning_level_id and e.status='active'
      and (new.year_of_study is null or new.year_of_study=e.year_of_study)
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists published_assignment_update_notifications on public.assignments;
create trigger published_assignment_update_notifications
  after update of status,title,subject_name,instructions,year_of_study,due_at,allow_late_submissions,rubric,attachment_path,unit_offering_id,programme_id,learning_level_id
  on public.assignments
  for each row
  execute function public.notify_published_assignment_update();
revoke all on function public.notify_published_assignment_update() from public,anon,authenticated;

create or replace function public.notify_published_assessment_update()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status not in ('published','scheduled','closed','suspended') or old.status not in ('published','scheduled','closed','suspended') or (
    old.title is not distinct from new.title
    and old.unit_name is not distinct from new.unit_name
    and old.instructions is not distinct from new.instructions
    and old.study_year is not distinct from new.study_year
    and old.semester is not distinct from new.semester
    and old.academic_year is not distinct from new.academic_year
    and old.opens_at is not distinct from new.opens_at
    and old.closes_at is not distinct from new.closes_at
    and old.duration_minutes is not distinct from new.duration_minutes
    and old.max_attempts is not distinct from new.max_attempts
    and old.total_marks is not distinct from new.total_marks
    and old.pass_marks is not distinct from new.pass_marks
    and old.unit_offering_id is not distinct from new.unit_offering_id
    and old.assessment_type is not distinct from new.assessment_type
    and old.status is not distinct from new.status
  ) then
    return new;
  end if;

  if new.unit_offering_id is not null then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select se.student_id,
      'assessment-updated:'||new.id||':'||se.student_id||':'||to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
      'assessment_updated',new.title,
      'An examination or CAT you can access was updated. Review its latest status, instructions and schedule.',
      'exams',new.id
    from public.student_unit_enrolments se
    where se.unit_offering_id=new.unit_offering_id and se.status='enrolled'
      and exists (
        select 1 from public.role_assignments ra
        join public.institution_memberships im on im.user_id=ra.user_id and im.institution_id=ra.institution_id
        where ra.user_id=se.student_id and ra.institution_id=new.institution_id
          and ra.role='institutional_student' and ra.status='active' and im.status='active'
      )
    on conflict(event_key) do nothing;
  else
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select e.user_id,
      'assessment-updated:'||new.id||':'||e.user_id||':'||to_char(clock_timestamp(),'YYYYMMDDHH24MISSUS'),
      'assessment_updated',new.title,
      'An examination or CAT you can access was updated. Review the latest instructions and schedule.',
      'exams',new.id
    from public.student_enrolments e
    where e.institution_id=new.institution_id and e.programme_id=new.programme_id
      and e.learning_level_id=new.learning_level_id and e.status='active'
      and (new.study_year is null or new.study_year=e.year_of_study)
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists published_assessment_update_notifications on public.assessments;
create trigger published_assessment_update_notifications
  after update of status,title,unit_name,instructions,study_year,semester,academic_year,opens_at,closes_at,duration_minutes,max_attempts,total_marks,pass_marks,unit_offering_id,assessment_type
  on public.assessments
  for each row
  execute function public.notify_published_assessment_update();
revoke all on function public.notify_published_assessment_update() from public,anon,authenticated;
