-- Append-only archive for verified academic results imported from prior systems.
create table if not exists public.historical_academic_results (
  id uuid primary key default gen_random_uuid(),
  institution_id uuid not null references public.institutions(id),
  student_id uuid not null references auth.users(id),
  unit_offering_id uuid references public.institution_unit_offerings(id),
  unit_code text not null check (length(trim(unit_code)) between 1 and 40),
  unit_name text not null check (length(trim(unit_name)) between 1 and 180),
  academic_year text not null check (length(trim(academic_year)) between 1 and 24),
  semester text not null check (length(trim(semester)) between 1 and 40),
  score numeric(8,2),
  maximum_score numeric(8,2),
  grade text not null default '' check (length(grade) <= 20),
  credits numeric(6,2),
  source_reference text not null check (length(trim(source_reference)) between 2 and 160),
  recorded_by uuid not null references auth.users(id),
  supersedes_id uuid references public.historical_academic_results(id),
  recorded_at timestamptz not null default now(),
  check ((score is null and maximum_score is null) or (score >= 0 and maximum_score > 0 and score <= maximum_score)),
  check (credits is null or credits >= 0),
  unique (supersedes_id)
);
create index if not exists historical_results_student_idx on public.historical_academic_results(student_id, academic_year desc, semester);
create index if not exists historical_results_institution_idx on public.historical_academic_results(institution_id, recorded_at desc);
alter table public.historical_academic_results enable row level security;
revoke all on public.historical_academic_results from anon, authenticated;
grant select on public.historical_academic_results to authenticated;

drop policy if exists historical_results_read_scoped on public.historical_academic_results;
create policy historical_results_read_scoped on public.historical_academic_results for select to authenticated using (
  student_id = auth.uid() or public.is_global_admin() or public.is_active_institution_admin(institution_id)
);

create or replace function public.record_historical_academic_result(
  p_institution_id uuid, p_student_id uuid, p_unit_offering_id uuid,
  p_unit_code text, p_unit_name text, p_academic_year text, p_semester text,
  p_score numeric, p_maximum_score numeric, p_grade text, p_credits numeric,
  p_source_reference text, p_supersedes_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare new_id uuid; prior public.historical_academic_results%rowtype;
begin
  if auth.uid() is null or not (public.is_global_admin() or public.is_active_institution_admin(p_institution_id)) then
    raise exception 'Historical academic record access denied';
  end if;
  if not exists(select 1 from public.institutional_records r where r.institution_id=p_institution_id and r.account_user_id=p_student_id and r.account_type='student' and r.verification_status='verified') then
    raise exception 'Student must have a verified institutional record';
  end if;
  if p_unit_offering_id is not null and not exists(
    select 1 from public.institution_unit_offerings o
    join public.academic_units u on u.id=o.academic_unit_id
    join public.institution_academic_terms t on t.id=o.academic_term_id
    where o.id=p_unit_offering_id and o.institution_id=p_institution_id
      and lower(trim(u.code))=lower(trim(p_unit_code)) and lower(trim(u.name))=lower(trim(p_unit_name))
      and lower(trim(t.academic_year))=lower(trim(p_academic_year)) and lower(trim(t.semester))=lower(trim(p_semester))
  ) then
    raise exception 'Unit, year or semester does not match the selected offering';
  end if;
  if p_supersedes_id is not null then
    select * into prior from public.historical_academic_results r where r.id=p_supersedes_id and r.institution_id=p_institution_id and r.student_id=p_student_id;
    if not found or lower(trim(prior.unit_code))<>lower(trim(p_unit_code)) or lower(trim(prior.unit_name))<>lower(trim(p_unit_name)) or lower(trim(prior.academic_year))<>lower(trim(p_academic_year)) or lower(trim(prior.semester))<>lower(trim(p_semester)) then
      raise exception 'Correction must refer to the same student, unit and academic period';
    end if;
  end if;
  insert into public.historical_academic_results(institution_id,student_id,unit_offering_id,unit_code,unit_name,academic_year,semester,score,maximum_score,grade,credits,source_reference,recorded_by,supersedes_id)
  values(p_institution_id,p_student_id,p_unit_offering_id,left(trim(p_unit_code),40),left(trim(p_unit_name),180),left(trim(p_academic_year),24),left(trim(p_semester),40),p_score,p_maximum_score,left(trim(coalesce(p_grade,'')),20),p_credits,left(trim(p_source_reference),160),auth.uid(),p_supersedes_id)
  returning id into new_id;
  insert into public.audit_events(actor_id,institution_id,action,target_type,target_id,metadata)
  values(auth.uid(),p_institution_id,'historical_result.recorded','historical_academic_result',new_id::text,jsonb_build_object('student_id',p_student_id,'supersedes_id',p_supersedes_id,'source_reference',left(trim(p_source_reference),160)));
  return new_id;
end;
$$;
revoke all on function public.record_historical_academic_result(uuid,uuid,uuid,text,text,text,text,numeric,numeric,text,numeric,text,uuid) from public,anon;
grant execute on function public.record_historical_academic_result(uuid,uuid,uuid,text,text,text,text,numeric,numeric,text,numeric,text,uuid) to authenticated;

create or replace function public.prevent_historical_result_mutation() returns trigger
language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Historical academic records are append-only'; end;
$$;
revoke all on function public.prevent_historical_result_mutation() from public,anon,authenticated;
drop trigger if exists historical_results_immutable on public.historical_academic_results;
create trigger historical_results_immutable before update or delete on public.historical_academic_results for each row execute function public.prevent_historical_result_mutation();
