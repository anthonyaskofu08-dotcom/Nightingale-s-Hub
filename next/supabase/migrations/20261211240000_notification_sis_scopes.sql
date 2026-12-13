-- Deliver publication notifications to either the legacy programme enrolment
-- or the narrower SIS unit enrolment used by linked coursework.
create or replace function public.notify_assignment_publication()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
    if new.unit_offering_id is not null then
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      select se.student_id,'assignment:'||new.id||':'||se.student_id,'assignment_published',new.title,
        'A new assignment is available for '||new.subject_name||'.','assignments',new.id
      from public.student_unit_enrolments se
      where se.unit_offering_id=new.unit_offering_id and se.status='enrolled'
        and exists(select 1 from public.role_assignments ra join public.institution_memberships im
          on im.user_id=ra.user_id and im.institution_id=ra.institution_id
          where ra.user_id=se.student_id and ra.institution_id=new.institution_id
            and ra.role='institutional_student' and ra.status='active' and im.status='active')
      on conflict(event_key) do nothing;
    else
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      select e.user_id,'assignment:'||new.id||':'||e.user_id,'assignment_published',new.title,
        'A new assignment is available for '||new.subject_name||'.','assignments',new.id
      from public.student_enrolments e where e.institution_id=new.institution_id and e.programme_id=new.programme_id
        and e.learning_level_id=new.learning_level_id and e.status='active'
        and (new.year_of_study is null or new.year_of_study=e.year_of_study)
      on conflict(event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.notify_assessment_publication()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status in ('published','scheduled') and (tg_op='INSERT' or old.status not in ('published','scheduled')) then
    if new.unit_offering_id is not null then
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      select se.student_id,'assessment:'||new.id||':'||se.student_id,'assessment_published',new.title,
        'A new '||new.assessment_type||' is available for '||new.unit_name||'.','exams',new.id
      from public.student_unit_enrolments se
      where se.unit_offering_id=new.unit_offering_id and se.status='enrolled'
        and exists(select 1 from public.role_assignments ra join public.institution_memberships im
          on im.user_id=ra.user_id and im.institution_id=ra.institution_id
          where ra.user_id=se.student_id and ra.institution_id=new.institution_id
            and ra.role='institutional_student' and ra.status='active' and im.status='active')
      on conflict(event_key) do nothing;
    else
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      select e.user_id,'assessment:'||new.id||':'||e.user_id,'assessment_published',new.title,
        'A new '||new.assessment_type||' is available for '||new.unit_name||'.','exams',new.id
      from public.student_enrolments e where e.institution_id=new.institution_id and e.programme_id=new.programme_id
        and e.learning_level_id=new.learning_level_id and e.status='active'
        and (new.study_year is null or e.year_of_study=new.study_year)
      on conflict(event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.notify_assignment_publication(),public.notify_assessment_publication() from public,anon,authenticated;
