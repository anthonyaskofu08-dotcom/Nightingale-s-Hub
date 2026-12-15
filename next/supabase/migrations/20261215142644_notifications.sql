-- Owner-scoped notification inbox populated from actual academic events.
create table if not exists public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null unique,
  event_type text not null check(event_type in ('assignment_published','assignment_submitted','assignment_feedback','assessment_published','assessment_submitted','assessment_results')),
  title text not null check(length(trim(title)) between 1 and 200),
  body text not null default '' check(length(body)<=1200),
  target_screen text not null,
  entity_id uuid,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index if not exists user_notifications_inbox_idx on public.user_notifications(user_id,created_at desc);
alter table public.user_notifications enable row level security;
create policy user_notifications_owner_read on public.user_notifications for select to authenticated using(user_id=auth.uid());
revoke all on public.user_notifications from public,anon,authenticated;
grant select on public.user_notifications to authenticated;

create or replace function public.mark_user_notification_read(p_notification_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  update public.user_notifications set read_at=coalesce(read_at,now()) where id=p_notification_id and user_id=auth.uid();
  if not found then raise exception 'Notification access denied'; end if;
end;
$$;
revoke all on function public.mark_user_notification_read(uuid) from public,anon;
grant execute on function public.mark_user_notification_read(uuid) to authenticated;

create or replace function public.notify_assignment_publication()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status='published' and (tg_op='INSERT' or old.status is distinct from 'published') then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select e.user_id,'assignment:'||new.id||':'||e.user_id,'assignment_published',new.title,'A new assignment is available for '||new.subject_name||'.','assignments',new.id
    from public.student_enrolments e where e.institution_id=new.institution_id and e.programme_id=new.programme_id and e.learning_level_id=new.learning_level_id and e.status='active'
      and (new.year_of_study is null or new.year_of_study=e.year_of_study)
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger assignment_publication_notification after insert or update of status on public.assignments for each row execute function public.notify_assignment_publication();
revoke all on function public.notify_assignment_publication() from public,anon,authenticated;

create or replace function public.notify_assignment_submission()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.assignments%rowtype;
begin
  select * into a from public.assignments where id=new.assignment_id;
  if found then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    values(a.lecturer_id,'submission:'||new.id,'assignment_submitted','Assignment submitted',
      'A student submitted work for '||a.title||'.','assignment-support',new.id)
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger assignment_submission_notification after insert on public.assignment_submissions for each row execute function public.notify_assignment_submission();
revoke all on function public.notify_assignment_submission() from public,anon,authenticated;

create or replace function public.notify_assignment_feedback()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare target_user uuid; assignment_title text;
begin
  if new.released_at is not null and (tg_op='INSERT' or old.released_at is null) then
    select s.student_id,a.title into target_user,assignment_title from public.assignment_submissions s join public.assignments a on a.id=s.assignment_id where s.id=new.submission_id;
    if target_user is not null then
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      values(target_user,'feedback:'||new.id,'assignment_feedback','Assignment feedback released','Feedback is available for '||assignment_title||'.','assignments',new.submission_id)
      on conflict(event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;
create trigger assignment_feedback_notification after insert or update of released_at on public.assignment_reviews for each row execute function public.notify_assignment_feedback();
revoke all on function public.notify_assignment_feedback() from public,anon,authenticated;

create or replace function public.notify_assessment_publication()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.status in ('published','scheduled') and (tg_op='INSERT' or old.status not in ('published','scheduled')) then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select e.user_id,'assessment:'||new.id||':'||e.user_id,'assessment_published',new.title,'A new '||new.assessment_type||' is available for '||new.unit_name||'.','exams',new.id
    from public.student_enrolments e where e.institution_id=new.institution_id and e.programme_id=new.programme_id and e.learning_level_id=new.learning_level_id and e.status='active'
      and (new.study_year is null or e.year_of_study=new.study_year)
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger assessment_publication_notification after insert or update of status on public.assessments for each row execute function public.notify_assessment_publication();
revoke all on function public.notify_assessment_publication() from public,anon,authenticated;

create or replace function public.notify_assessment_submission()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare a public.assessments%rowtype;
begin
  if new.submitted_at is not null and (tg_op='INSERT' or old.submitted_at is null) then
    select * into a from public.assessments where id=new.assessment_id;
    if found then
      insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
      values(a.created_by,'exam-submission:'||new.id,'assessment_submitted','Assessment attempt submitted',
        'A student submitted an attempt for '||a.title||'.','assessment-prep',new.id)
      on conflict(event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;
create trigger assessment_submission_notification after insert or update of submitted_at on public.assessment_attempts for each row execute function public.notify_assessment_submission();
revoke all on function public.notify_assessment_submission() from public,anon,authenticated;

create or replace function public.notify_assessment_results()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.results_published_at is not null and (tg_op='INSERT' or old.results_published_at is null) then
    insert into public.user_notifications(user_id,event_key,event_type,title,body,target_screen,entity_id)
    select x.student_id,'exam-results:'||x.id,'assessment_results','Assessment results released','Results are available for '||new.title||'.','exams',x.id
    from public.assessment_attempts x where x.assessment_id=new.id and x.status in ('submitted','marked')
    on conflict(event_key) do nothing;
  end if;
  return new;
end;
$$;
create trigger assessment_results_notification after insert or update of results_published_at on public.assessments for each row execute function public.notify_assessment_results();
revoke all on function public.notify_assessment_results() from public,anon,authenticated;
