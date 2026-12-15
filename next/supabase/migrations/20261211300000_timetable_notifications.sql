alter table public.user_notifications drop constraint if exists user_notifications_event_type_check;
alter table public.user_notifications add constraint user_notifications_event_type_check
  check(event_type in ('assignment_published','assignment_submitted','assignment_feedback','assessment_published','assessment_submitted','assessment_results','class_scheduled','class_cancelled'));

create or replace function public.notify_class_session_change() returns trigger
language plpgsql security definer set search_path=pg_catalog,public as $$
declare kind text; event_key_suffix text;
begin
  if tg_op='INSERT' and new.status='scheduled' then kind:='class_scheduled'; event_key_suffix:='scheduled';
  elsif tg_op='UPDATE' and old.status is distinct from 'cancelled' and new.status='cancelled' then kind:='class_cancelled'; event_key_suffix:='cancelled';
  else return new;
  end if;
  insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
  select se.student_id,'class-session:'||new.id||':'||se.student_id||':'||event_key_suffix,kind,new.title,
    case when kind='class_cancelled' then 'This class session was cancelled.' else 'A class session has been scheduled for your enrolled unit.' end,
    'timetable',new.id
  from public.student_unit_enrolments se
  where se.unit_offering_id=new.unit_offering_id and se.status='enrolled'
    and exists(select 1 from public.role_assignments ra join public.institution_memberships im
      on im.user_id=ra.user_id and im.institution_id=ra.institution_id
      where ra.user_id=se.student_id and ra.institution_id=new.institution_id
        and ra.role='institutional_student' and ra.status='active' and im.status='active')
  on conflict(event_key) do nothing;
  return new;
end;
$$;
drop trigger if exists class_session_notifications on public.institution_class_sessions;
create trigger class_session_notifications after insert or update of status on public.institution_class_sessions
for each row execute function public.notify_class_session_change();
revoke all on function public.notify_class_session_change() from public,anon,authenticated;
