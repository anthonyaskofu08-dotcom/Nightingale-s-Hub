-- Keep unpublished marks and tutor feedback private.
-- Tutors read their own mark sheets through a server-authorized RPC.

revoke select (manual_score, feedback)
  on table public.assessment_attempts
  from authenticated, anon;

create or replace function public.get_my_physical_assessment_marks(p_assessment_id uuid)
returns table(
  student_id uuid,
  manual_score numeric,
  result_status text,
  feedback text
)
language plpgsql
security definer
set search_path = pg_catalog, public, auth
as $$
declare
  a public.assessments%rowtype;
  v_actor uuid := auth.uid();
begin
  if v_actor is null then raise exception 'Sign in is required'; end if;

  select * into a
  from public.assessments
  where id=p_assessment_id
  for share;

  if not found or a.created_by<>v_actor
     or a.delivery_mode<>'physical'
     or a.results_published_at is not null then
    raise exception 'Physical assessment access denied';
  end if;

  if not exists (
    select 1 from public.lecturer_unit_allocations la
    where la.lecturer_id=v_actor
      and la.unit_offering_id=a.unit_offering_id
      and la.institution_id=a.institution_id
      and la.status='active'
  ) or not (
    public.is_active_academic_member(v_actor,a.institution_id,'tutor')
    or public.is_active_academic_member(v_actor,a.institution_id,'lecturer')
  ) then
    raise exception 'Your active teaching allocation is required';
  end if;

  return query
  select x.student_id,x.manual_score,x.result_status,x.feedback
  from public.assessment_attempts x
  where x.assessment_id=a.id
  order by x.student_id;
end;
$$;

revoke all on function public.get_my_physical_assessment_marks(uuid) from public,anon;
grant execute on function public.get_my_physical_assessment_marks(uuid) to authenticated;
