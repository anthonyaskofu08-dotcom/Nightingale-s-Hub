-- Keep unit enrolment history append-only. An administrator may advance an
-- active enrolment once to a completed or withdrawn terminal state.
revoke update, delete on public.student_unit_enrolments from authenticated;
grant select, insert on public.student_unit_enrolments to authenticated;

create or replace function public.transition_student_unit_enrolment(p_enrolment_id uuid, p_status text)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare e public.student_unit_enrolments%rowtype;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  if p_status not in ('completed','withdrawn') then raise exception 'Invalid academic progression status'; end if;
  select * into e from public.student_unit_enrolments where id=p_enrolment_id for update;
  if not found or not (public.is_global_admin() or public.is_active_institution_admin(e.institution_id)) then
    raise exception 'Academic progression access denied';
  end if;
  if e.status <> 'enrolled' then raise exception 'Only active unit enrolments can be closed'; end if;
  update public.student_unit_enrolments set status=p_status,updated_at=now() where id=e.id;
end;
$$;
revoke all on function public.transition_student_unit_enrolment(uuid,text) from public,anon;
grant execute on function public.transition_student_unit_enrolment(uuid,text) to authenticated;
