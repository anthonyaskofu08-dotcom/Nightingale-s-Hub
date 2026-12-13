-- Replace a draft assessment's question set atomically after revalidating scope.
create or replace function public.replace_assessment_question_set(p_assessment_id uuid, p_question_ids uuid[])
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare a public.assessments%rowtype; item_count integer;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into a from public.assessments where id=p_assessment_id for update;
  if not found or a.created_by<>auth.uid() or a.status<>'draft' or a.results_published_at is not null then
    raise exception 'Only the assessment author can edit a draft question set';
  end if;
  if p_question_ids is null or cardinality(p_question_ids)=0 or cardinality(p_question_ids)>500 then
    raise exception 'Select between 1 and 500 questions';
  end if;
  select count(distinct qid) into item_count from unnest(p_question_ids) as q(qid);
  if item_count<>cardinality(p_question_ids) then raise exception 'Question selection contains duplicates'; end if;
  if exists(
    select 1 from unnest(p_question_ids) as q(qid)
    left join public.assessment_questions bank on bank.id=q.qid
    where bank.id is null or bank.status not in ('draft','published')
      or (bank.status='draft' and bank.author_id<>auth.uid())
      or bank.institution_id<>a.institution_id or bank.unit_offering_id is distinct from a.unit_offering_id
  ) then raise exception 'Every question must be published for this allocated unit offering'; end if;
  delete from public.assessment_items where assessment_id=a.id;
  insert into public.assessment_items(assessment_id,question_id,position,marks)
  select a.id,qid,ordinality::integer-1,bank.marks
  from unnest(p_question_ids) with ordinality as selected(qid,ordinality)
  join public.assessment_questions bank on bank.id=selected.qid;
  insert into public.assessment_audit_events(assessment_id,actor_id,event_type,details)
  values(a.id,auth.uid(),'question_set_replaced',jsonb_build_object('question_count',item_count));
end;
$$;
revoke all on function public.replace_assessment_question_set(uuid,uuid[]) from public,anon;
grant execute on function public.replace_assessment_question_set(uuid,uuid[]) to authenticated;
