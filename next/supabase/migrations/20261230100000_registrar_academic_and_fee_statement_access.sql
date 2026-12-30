-- Registrar appointment: academic read access and student fee-statement access.
-- This grants no accounting, posting, reconciliation or finance-management powers.
begin;

create or replace function private.has_institution_permission(target_institution uuid, required_permission text)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select public.is_active_institution_admin(target_institution)
    or exists (
      select 1 from public.institution_staff_access a
      where a.user_id=(select auth.uid())
        and a.institution_id=target_institution
        and a.status='active'
        and case a.access_profile
          when 'registrar' then required_permission=any(array[
            'institution.read','students.read','students.manage','records.read','records.manage',
            'academics.read','assessments.read','fees.read'
          ])
          when 'principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'deputy_principal' then required_permission=any(array['institution.read','students.read','academics.read','assessments.read','reports.read'])
          when 'head_of_department' then required_permission='institution.read'
          when 'examinations_officer' then required_permission=any(array['institution.read','assessments.read','assessments.manage','records.read','timetable.read'])
          when 'finance_officer' then required_permission=any(array['finance.view','finance.record','finance.reconcile'])
          when 'student_affairs_officer' then required_permission=any(array['institution.read','students.read','announcements.read','announcements.manage','notifications.read'])
          when 'matron' then required_permission=any(array['institution.read','hostels.read','hostels.manage'])
          when 'clinical_instructor' then required_permission=any(array['institution.read','academics.read','assessments.read'])
          when 'clinical_placement_coordinator' then required_permission=any(array['institution.read'])
          when 'skills_lab_instructor' then required_permission=any(array['institution.read','academics.read'])
          when 'research_coordinator' then required_permission=any(array['institution.read'])
          when 'quality_assurance_officer' then required_permission=any(array['institution.read'])
          when 'ict_technician' then required_permission=any(array['institution.read'])
          when 'librarian' then required_permission=any(array['institution.read','library.read','library.manage'])
          when 'procurement_officer' then required_permission=any(array['institution.read','procurement.read','procurement.manage'])
          when 'human_resources_officer' then required_permission=any(array['institution.read','staff.read','staff.manage'])
          when 'secretary' then required_permission=any(array['institution.read'])
          when 'stores_officer' then required_permission=any(array['institution.read','stores.read','stores.manage'])
          when 'maintenance_officer' then required_permission=any(array['institution.read'])
          when 'security_officer' then required_permission=any(array['institution.read'])
          when 'groundskeeper' then required_permission=any(array['institution.read'])
          when 'driver' then required_permission=any(array['institution.read'])
          else false
        end
    );
$function$;
revoke all on function private.has_institution_permission(uuid,text) from public,anon;
grant execute on function private.has_institution_permission(uuid,text) to authenticated;

create or replace function private.has_institution_fee_statement_access(target_institution uuid,target_student uuid)
returns boolean
language sql stable security definer
set search_path=pg_catalog,public,auth,private
as $function$
  select (select auth.uid()) is not null
    and exists(
      select 1
      from public.institution_memberships staff_membership
      join public.institution_staff_access appointment
        on appointment.institution_id=staff_membership.institution_id
       and appointment.user_id=staff_membership.user_id
      join public.institution_memberships student_membership
        on student_membership.institution_id=staff_membership.institution_id
       and student_membership.user_id=target_student
      join public.role_assignments student_role
        on student_role.institution_id=student_membership.institution_id
       and student_role.user_id=student_membership.user_id
       and student_role.role='institutional_student'
       and student_role.status='active'
      where staff_membership.user_id=(select auth.uid())
        and staff_membership.institution_id=target_institution
        and staff_membership.status='active'
        and appointment.access_profile='registrar'
        and appointment.status='active'
        and student_membership.status='active'
    );
$function$;
revoke all on function private.has_institution_fee_statement_access(uuid,uuid) from public,anon;
grant execute on function private.has_institution_fee_statement_access(uuid,uuid) to authenticated;

drop policy if exists fee_invoices_read on public.institution_fee_invoices;
create policy fee_invoices_read on public.institution_fee_invoices for select to authenticated
using (
  public.has_institution_finance_permission(institution_id,'view')
  or student_id=(select auth.uid())
  or private.has_institution_fee_statement_access(institution_id,student_id)
);

drop policy if exists fee_invoice_lines_read on public.institution_fee_invoice_lines;
create policy fee_invoice_lines_read on public.institution_fee_invoice_lines for select to authenticated
using (
  exists(
    select 1 from public.institution_fee_invoices i
    where i.id=invoice_id
      and (
        public.has_institution_finance_permission(i.institution_id,'view')
        or i.student_id=(select auth.uid())
        or private.has_institution_fee_statement_access(i.institution_id,i.student_id)
      )
  )
);

drop policy if exists fee_payments_read on public.institution_fee_payments;
create policy fee_payments_read on public.institution_fee_payments for select to authenticated
using (
  public.has_institution_finance_permission(institution_id,'view')
  or student_id=(select auth.uid())
  or private.has_institution_fee_statement_access(institution_id,student_id)
);

drop policy if exists fee_allocations_read on public.institution_fee_payment_allocations;
create policy fee_allocations_read on public.institution_fee_payment_allocations for select to authenticated
using (
  exists(
    select 1 from public.institution_fee_payments p
    where p.id=payment_id
      and (
        public.has_institution_finance_permission(p.institution_id,'view')
        or p.student_id=(select auth.uid())
        or private.has_institution_fee_statement_access(p.institution_id,p.student_id)
      )
  )
);

-- Registrar can resolve the institution's student directory for statement lookup.
create or replace function public.list_institution_finance_students(p_institution_id uuid)
returns table(user_id uuid,display_name text)
language plpgsql stable security definer set search_path=pg_catalog,public,private
as $$
begin
  if not (
    public.has_institution_finance_permission(p_institution_id,'view')
    or public.has_institution_finance_permission(p_institution_id,'record')
    or private.has_institution_permission(p_institution_id,'fees.read')
  ) then
    raise exception 'Institution student fee-statement access required';
  end if;
  return query
    select r.user_id,coalesce(nullif(trim(p.display_name),''),r.user_id::text)
    from public.role_assignments r
    join public.institution_memberships m on m.user_id=r.user_id and m.institution_id=r.institution_id and m.status='active'
    left join public.profiles p on p.id=r.user_id
    where r.institution_id=p_institution_id and r.role='institutional_student' and r.status='active'
    order by coalesce(nullif(trim(p.display_name),''),r.user_id::text);
end;
$$;
revoke all on function public.list_institution_finance_students(uuid) from public,anon;
grant execute on function public.list_institution_finance_students(uuid) to authenticated;

commit;
