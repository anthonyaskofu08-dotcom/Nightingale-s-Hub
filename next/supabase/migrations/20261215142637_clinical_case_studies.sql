-- Reviewed clinical learning cases and private student reflections.
-- Case publishing is restricted to platform administrators. Student work is owner-scoped.
create table if not exists public.clinical_case_studies (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 180),
  summary text not null default '' check (length(summary) <= 1200),
  scenario_markdown text not null check (length(trim(scenario_markdown)) between 1 and 30000),
  subject text not null default '' check (length(subject) <= 160),
  programme_level text,
  topic text,
  learning_outcomes text[] not null default '{}',
  reflection_prompts text[] not null default '{}',
  publication_status text not null default 'draft' check (publication_status in ('draft','published','withdrawn')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz
);
create index if not exists clinical_case_studies_published_idx
  on public.clinical_case_studies (published_at desc) where publication_status = 'published';

create table if not exists public.student_case_study_work (
  id uuid primary key default gen_random_uuid(),
  case_study_id uuid not null references public.clinical_case_studies(id) on delete restrict,
  student_id uuid not null references auth.users(id) on delete cascade,
  answers jsonb not null default '{}'::jsonb check (jsonb_typeof(answers) = 'object'),
  status text not null default 'in_progress' check (status in ('in_progress','completed')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (case_study_id, student_id)
);
create index if not exists student_case_study_work_student_updated_idx
  on public.student_case_study_work (student_id, updated_at desc);

alter table public.clinical_case_studies enable row level security;
alter table public.student_case_study_work enable row level security;

drop policy if exists clinical_cases_read_published on public.clinical_case_studies;
create policy clinical_cases_read_published on public.clinical_case_studies
  for select to authenticated using (publication_status = 'published' or public.is_global_admin());
drop policy if exists clinical_cases_admin_insert on public.clinical_case_studies;
create policy clinical_cases_admin_insert on public.clinical_case_studies
  for insert to authenticated with check (public.is_global_admin() and created_by = auth.uid());
drop policy if exists clinical_cases_admin_update on public.clinical_case_studies;
create policy clinical_cases_admin_update on public.clinical_case_studies
  for update to authenticated using (public.is_global_admin()) with check (public.is_global_admin());
drop policy if exists clinical_cases_admin_delete on public.clinical_case_studies;
create policy clinical_cases_admin_delete on public.clinical_case_studies
  for delete to authenticated using (public.is_global_admin() and publication_status <> 'published');

drop policy if exists student_case_work_read_own on public.student_case_study_work;
create policy student_case_work_read_own on public.student_case_study_work
  for select to authenticated using (student_id = auth.uid());
drop policy if exists student_case_work_insert_own on public.student_case_study_work;
create policy student_case_work_insert_own on public.student_case_study_work
  for insert to authenticated with check (
    student_id = auth.uid() and exists (
      select 1 from public.clinical_case_studies c
      where c.id = case_study_id and c.publication_status = 'published'
    )
  );
drop policy if exists student_case_work_update_own on public.student_case_study_work;
create policy student_case_work_update_own on public.student_case_study_work
  for update to authenticated using (student_id = auth.uid()) with check (student_id = auth.uid());
grant select, insert, update, delete on public.clinical_case_studies to authenticated;
grant select, insert, update on public.student_case_study_work to authenticated;

create or replace function public.save_case_study_work(
  p_case_id uuid, p_answers jsonb, p_status text default 'in_progress'
) returns public.student_case_study_work
language plpgsql security invoker set search_path = public, pg_temp as $$
declare saved public.student_case_study_work;
begin
  if auth.uid() is null then raise exception 'authentication required'; end if;
  if jsonb_typeof(p_answers) <> 'object' or length(p_answers::text) > 40000 then
    raise exception 'invalid case responses';
  end if;
  if p_status not in ('in_progress','completed') then raise exception 'invalid work status'; end if;
  insert into public.student_case_study_work(case_study_id, student_id, answers, status)
  values (p_case_id, auth.uid(), p_answers, p_status)
  on conflict (case_study_id, student_id) do update
    set answers = excluded.answers, status = excluded.status, updated_at = now()
  returning * into saved;
  return saved;
end;
$$;
revoke all on function public.save_case_study_work(uuid,jsonb,text) from public, anon;
grant execute on function public.save_case_study_work(uuid,jsonb,text) to authenticated;
