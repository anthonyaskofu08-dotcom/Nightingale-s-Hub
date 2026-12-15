-- Link formal assignment records to the SIS unit offering while retaining
-- nullable legacy support for assignments created before the catalogue existed.
alter table public.assignments
  add column if not exists unit_offering_id uuid references public.institution_unit_offerings(id) on delete restrict;
create index if not exists assignments_unit_offering_idx on public.assignments(unit_offering_id) where unit_offering_id is not null;

create or replace function public.validate_assignment_unit_offering() returns trigger
language plpgsql set search_path = pg_catalog, public as $$
declare offering public.institution_unit_offerings%rowtype;
begin
  if new.unit_offering_id is null then return new; end if;
  select * into offering from public.institution_unit_offerings where id = new.unit_offering_id;
  if not found or offering.institution_id <> new.institution_id or offering.programme_id <> new.programme_id
     or offering.learning_level_id <> new.learning_level_id
     or (new.year_of_study ~ '^[0-9]{1,2}$' and new.year_of_study::integer <> offering.year_of_study)
     or offering.status <> 'active' then
    raise exception 'Assignment scope does not match its academic unit offering';
  end if;
  if not exists (
    select 1 from public.lecturer_unit_allocations la where la.lecturer_id = new.lecturer_id
      and la.unit_offering_id = new.unit_offering_id and la.institution_id = new.institution_id and la.status = 'active'
  ) or not (
    public.is_active_academic_member(new.lecturer_id, new.institution_id, 'tutor')
    or public.is_active_academic_member(new.lecturer_id, new.institution_id, 'lecturer')
  ) then raise exception 'Assignment lecturer is not allocated to this unit offering'; end if;
  return new;
end;
$$;
drop trigger if exists validate_assignment_unit_offering on public.assignments;
create trigger validate_assignment_unit_offering before insert or update of unit_offering_id, institution_id, programme_id, learning_level_id, year_of_study, lecturer_id on public.assignments
for each row execute function public.validate_assignment_unit_offering();

drop policy if exists assignments_student_read on public.assignments;
create policy assignments_student_read on public.assignments for select to authenticated using (
  status in ('published','closed') and (
    (unit_offering_id is not null and exists (
      select 1 from public.student_unit_enrolments se where se.student_id = auth.uid()
        and se.unit_offering_id = assignments.unit_offering_id and se.status = 'enrolled'
    ) and public.is_active_academic_member(auth.uid(), assignments.institution_id, 'institutional_student')) or (unit_offering_id is null and exists (
      select 1 from public.student_enrolments e where e.user_id = auth.uid() and e.institution_id = assignments.institution_id
        and e.programme_id = assignments.programme_id and e.learning_level_id = assignments.learning_level_id and e.status = 'active'
        and (assignments.year_of_study is null or assignments.year_of_study = e.year_of_study)
    ))
  )
);

drop policy if exists assignments_lecturer_read on public.assignments;
create policy assignments_lecturer_read on public.assignments for select to authenticated using (
  (unit_offering_id is not null and exists (
    select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid()
      and la.unit_offering_id = assignments.unit_offering_id and la.status = 'active'
  )) or (unit_offering_id is null and exists (
    select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid()
      and ta.institution_id = assignments.institution_id and ta.status = 'active'
      and (ta.programme_id is null or ta.programme_id = assignments.programme_id)
      and lower(trim(ta.subject_name)) = lower(trim(assignments.subject_name))
  ))
);

drop policy if exists assignments_lecturer_insert on public.assignments;
create policy assignments_lecturer_insert on public.assignments for insert to authenticated with check (
  lecturer_id = auth.uid() and (
    (unit_offering_id is not null and exists (
      select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid()
        and la.unit_offering_id = assignments.unit_offering_id and la.institution_id = assignments.institution_id and la.status = 'active'
    )) or (unit_offering_id is null and exists (
      select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid()
        and ta.institution_id = assignments.institution_id and ta.status = 'active'
        and (ta.programme_id is null or ta.programme_id = assignments.programme_id)
        and lower(trim(ta.subject_name)) = lower(trim(assignments.subject_name))
    ))
  )
);

drop policy if exists assignments_lecturer_update on public.assignments;
create policy assignments_lecturer_update on public.assignments for update to authenticated
using (lecturer_id = auth.uid() and (
  (unit_offering_id is not null and exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid() and la.unit_offering_id = assignments.unit_offering_id and la.status = 'active'))
  or (unit_offering_id is null and exists (select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid() and ta.institution_id = assignments.institution_id and ta.status = 'active' and (ta.programme_id is null or ta.programme_id = assignments.programme_id) and lower(trim(ta.subject_name)) = lower(trim(assignments.subject_name))))
)) with check (lecturer_id = auth.uid() and (
  (unit_offering_id is not null and exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid() and la.unit_offering_id = assignments.unit_offering_id and la.status = 'active'))
  or (unit_offering_id is null and exists (select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid() and ta.institution_id = assignments.institution_id and ta.status = 'active' and (ta.programme_id is null or ta.programme_id = assignments.programme_id) and lower(trim(ta.subject_name)) = lower(trim(assignments.subject_name))))
));

drop policy if exists submissions_student_insert on public.assignment_submissions;
create policy submissions_student_insert on public.assignment_submissions for insert to authenticated with check (
  student_id = auth.uid() and exists (
    select 1 from public.assignments a where a.id = assignment_submissions.assignment_id and a.status = 'published'
      and (a.due_at is null or a.due_at >= now() or a.allow_late_submissions)
      and ((a.unit_offering_id is not null and exists (
        select 1 from public.student_unit_enrolments se where se.student_id = auth.uid()
          and se.unit_offering_id = a.unit_offering_id and se.status = 'enrolled'
      ) and public.is_active_academic_member(auth.uid(), a.institution_id, 'institutional_student')) or (a.unit_offering_id is null and exists (
        select 1 from public.student_enrolments e where e.user_id = auth.uid() and e.institution_id = a.institution_id
          and e.programme_id = a.programme_id and e.learning_level_id = a.learning_level_id and e.status = 'active'
          and (a.year_of_study is null or a.year_of_study = e.year_of_study)
      )))
  )
);

drop policy if exists submissions_lecturer_read on public.assignment_submissions;
create policy submissions_lecturer_read on public.assignment_submissions for select to authenticated using (
  exists (select 1 from public.assignments a where a.id = assignment_submissions.assignment_id and (
    (a.unit_offering_id is not null and exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid() and la.unit_offering_id = a.unit_offering_id and la.status = 'active'))
    or (a.unit_offering_id is null and exists (select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid() and ta.institution_id = a.institution_id and ta.status = 'active' and (ta.programme_id is null or ta.programme_id = a.programme_id) and lower(trim(ta.subject_name)) = lower(trim(a.subject_name)))
  )))
);

drop policy if exists reviews_lecturer_read on public.assignment_reviews;
create policy reviews_lecturer_read on public.assignment_reviews for select to authenticated using (
  exists (select 1 from public.assignment_submissions s join public.assignments a on a.id = s.assignment_id
    where s.id = assignment_reviews.submission_id and (
      (a.unit_offering_id is not null and exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid() and la.unit_offering_id = a.unit_offering_id and la.status = 'active'))
      or (a.unit_offering_id is null and exists (select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid() and ta.institution_id = a.institution_id and ta.status = 'active' and (ta.programme_id is null or ta.programme_id = a.programme_id) and lower(trim(ta.subject_name)) = lower(trim(a.subject_name)))
    )))
);
drop policy if exists reviews_lecturer_insert on public.assignment_reviews;
create policy reviews_lecturer_insert on public.assignment_reviews for insert to authenticated with check (
  reviewer_id = auth.uid() and exists (select 1 from public.assignment_submissions s join public.assignments a on a.id = s.assignment_id
    where s.id = assignment_reviews.submission_id and (
      (a.unit_offering_id is not null and exists (select 1 from public.lecturer_unit_allocations la where la.lecturer_id = auth.uid() and la.unit_offering_id = a.unit_offering_id and la.status = 'active'))
      or (a.unit_offering_id is null and exists (select 1 from public.tutor_authorizations ta where ta.tutor_user_id = auth.uid() and ta.institution_id = a.institution_id and ta.status = 'active' and (ta.programme_id is null or ta.programme_id = a.programme_id) and lower(trim(ta.subject_name)) = lower(trim(a.subject_name)))
    )))
);

grant update (unit_offering_id) on public.assignments to authenticated;
