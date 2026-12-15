-- Private student learning history. Human reads are visible only to the owner;
-- writes come from validated RPCs and transactional academic event triggers.
create table if not exists public.student_learning_activity (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  event_key text not null,
  activity_type text not null check(activity_type in ('resource_opened','assignment_submitted','assignment_feedback','assessment_submitted','assessment_results')),
  title text not null check(length(trim(title)) between 1 and 200),
  entity_id uuid,
  occurred_at timestamptz not null default now(),
  unique(user_id,event_key)
);
create index if not exists student_learning_activity_owner_idx on public.student_learning_activity(user_id,occurred_at desc);
alter table public.student_learning_activity enable row level security;
create policy student_learning_activity_owner_read on public.student_learning_activity for select to authenticated using(user_id=auth.uid());
revoke all on public.student_learning_activity from public,anon,authenticated;
grant select on public.student_learning_activity to authenticated;

create or replace function public.record_student_resource_open(p_resource_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare resource_title text; activity_key text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select title into resource_title from public.knowledge_library_resources
    where id=p_resource_id and publication_status='published';
  if resource_title is null then raise exception 'Resource is unavailable'; end if;
  activity_key:='resource:'||p_resource_id::text||':'||(now() at time zone 'UTC')::date::text;
  insert into public.student_learning_activity(user_id,event_key,activity_type,title,entity_id)
  values(auth.uid(),activity_key,'resource_opened',left(resource_title,200),p_resource_id)
  on conflict(user_id,event_key) do nothing;
end;
$$;
revoke all on function public.record_student_resource_open(uuid) from public,anon;
grant execute on function public.record_student_resource_open(uuid) to authenticated;

create or replace function public.track_student_assignment_submission()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare assignment_title text;
begin
  select title into assignment_title from public.assignments where id=new.assignment_id;
  if assignment_title is not null then
    insert into public.student_learning_activity(user_id,event_key,activity_type,title,entity_id)
    values(new.student_id,'assignment:'||new.id::text,'assignment_submitted',left(assignment_title,200),new.assignment_id)
    on conflict(user_id,event_key) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists student_assignment_activity on public.assignment_submissions;
create trigger student_assignment_activity after insert on public.assignment_submissions for each row execute function public.track_student_assignment_submission();
revoke all on function public.track_student_assignment_submission() from public,anon,authenticated;

create or replace function public.track_student_assignment_feedback()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare target_user uuid; assignment_title text;
begin
  if new.released_at is not null and (tg_op='INSERT' or old.released_at is null) then
    select s.student_id,a.title into target_user,assignment_title from public.assignment_submissions s join public.assignments a on a.id=s.assignment_id where s.id=new.submission_id;
    if target_user is not null then
      insert into public.student_learning_activity(user_id,event_key,activity_type,title,entity_id)
      values(target_user,'feedback:'||new.id::text,'assignment_feedback',left('Feedback released: '||assignment_title,200),new.submission_id)
      on conflict(user_id,event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists student_assignment_feedback_activity on public.assignment_reviews;
create trigger student_assignment_feedback_activity after insert or update of released_at on public.assignment_reviews for each row execute function public.track_student_assignment_feedback();
revoke all on function public.track_student_assignment_feedback() from public,anon,authenticated;

create or replace function public.track_student_assessment_submission()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare assessment_title text;
begin
  if new.submitted_at is not null and (tg_op='INSERT' or old.submitted_at is null) then
    select title into assessment_title from public.assessments where id=new.assessment_id;
    if assessment_title is not null then
      insert into public.student_learning_activity(user_id,event_key,activity_type,title,entity_id)
      values(new.student_id,'assessment:'||new.id::text,'assessment_submitted',left(assessment_title,200),new.assessment_id)
      on conflict(user_id,event_key) do nothing;
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists student_assessment_activity on public.assessment_attempts;
create trigger student_assessment_activity after insert or update of submitted_at on public.assessment_attempts for each row execute function public.track_student_assessment_submission();
revoke all on function public.track_student_assessment_submission() from public,anon,authenticated;

create or replace function public.track_student_assessment_results()
returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
begin
  if new.results_published_at is not null and (tg_op='INSERT' or old.results_published_at is null) then
    insert into public.student_learning_activity(user_id,event_key,activity_type,title,entity_id)
    select x.student_id,'assessment-results:'||x.id::text,'assessment_results',left('Results released: '||new.title,200),new.id
    from public.assessment_attempts x where x.assessment_id=new.id and x.status in ('submitted','marked')
    on conflict(user_id,event_key) do nothing;
  end if;
  return new;
end;
$$;
drop trigger if exists student_assessment_results_activity on public.assessments;
create trigger student_assessment_results_activity after insert or update of results_published_at on public.assessments for each row execute function public.track_student_assessment_results();
revoke all on function public.track_student_assessment_results() from public,anon,authenticated;
