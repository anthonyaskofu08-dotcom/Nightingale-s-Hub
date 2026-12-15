-- Use nested CASE evaluation so JSON null can never reach array-only JSONB functions.
create or replace function public.expire_overdue_assessment_attempts(p_batch_size integer default 500)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public, pg_temp
as $$
declare
  v_attempt public.assessment_attempts%rowtype;
  v_auto_score numeric(8,2);
  v_manual_needed boolean;
  v_processed integer := 0;
begin
  if p_batch_size < 1 or p_batch_size > 5000 then
    raise exception 'Batch size must be between 1 and 5000';
  end if;

  for v_attempt in
    select *
    from public.assessment_attempts
    where status = 'in_progress'
      and deadline_at <= statement_timestamp()
    order by deadline_at, id
    limit p_batch_size
    for update skip locked
  loop
    update public.assessment_attempt_responses r
    set auto_marks = case
      when i.question_type = 'multiple_select' then
        case
          when jsonb_typeof(r.response) = 'array' then
            case
              when (
                select coalesce(array_agg(v.value order by v.value), array[]::text[])
                from jsonb_array_elements_text(r.response) as v(value)
              ) = (
                select coalesce(array_agg(v.value order by v.value), array[]::text[])
                from jsonb_array_elements_text(k.correct_answer) as v(value)
              ) then i.marks
              else 0
            end
          else 0
        end
      when i.question_type in ('multiple_choice','true_false')
        and r.response = k.correct_answer then i.marks
      when i.question_type in ('multiple_choice','multiple_select','true_false') then 0
      else null
    end
    from public.assessment_attempt_items i
    join public.assessment_attempt_keys k
      on k.attempt_id = i.attempt_id and k.question_id = i.question_id
    where r.attempt_id = v_attempt.id
      and r.question_id = i.question_id;

    select
      coalesce(sum(r.auto_marks), 0),
      exists (
        select 1
        from public.assessment_attempt_items written
        where written.attempt_id = v_attempt.id
          and written.question_type not in ('multiple_choice','multiple_select','true_false')
      )
    into v_auto_score, v_manual_needed
    from public.assessment_attempt_items i
    left join public.assessment_attempt_responses r
      on r.attempt_id = i.attempt_id and r.question_id = i.question_id
    where i.attempt_id = v_attempt.id;

    update public.assessment_attempts
    set auto_score = v_auto_score,
        submitted_at = deadline_at,
        status = case when v_manual_needed then 'needs_marking' else 'submitted' end
    where id = v_attempt.id
      and status = 'in_progress';

    insert into public.assessment_audit_events(
      assessment_id, attempt_id, actor_id, event_type, details
    )
    values (
      v_attempt.assessment_id, v_attempt.id, null,
      'attempt_auto_submitted_after_deadline',
      jsonb_build_object(
        'deadline_at', v_attempt.deadline_at,
        'auto_score', v_auto_score,
        'needs_manual_marking', v_manual_needed
      )
    );

    v_processed := v_processed + 1;
  end loop;

  return v_processed;
end;
$$;

revoke all on function public.expire_overdue_assessment_attempts(integer) from public, anon, authenticated;
