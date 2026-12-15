-- Private, persistent academic research drafts. Does not create formal assignment submissions.
create table if not exists public.student_research_projects (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  linked_assignment_id uuid references public.assignments(id) on delete set null,
  title text not null check (length(trim(title)) between 1 and 200),
  assignment_prompt text not null default '' check (length(assignment_prompt) <= 12000),
  outline text not null default '' check (length(outline) <= 20000),
  editor_html text not null default '' check (length(editor_html) <= 500000),
  references_data jsonb not null default '[]'::jsonb check (jsonb_typeof(references_data) = 'array'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists student_research_projects_owner_updated_idx
  on public.student_research_projects (owner_id, updated_at desc);

alter table public.student_research_projects enable row level security;

create policy student_research_projects_owner_read
  on public.student_research_projects for select to authenticated
  using (owner_id = auth.uid());
create policy student_research_projects_owner_insert
  on public.student_research_projects for insert to authenticated
  with check (owner_id = auth.uid());
create policy student_research_projects_owner_update
  on public.student_research_projects for update to authenticated
  using (owner_id = auth.uid()) with check (owner_id = auth.uid());
create policy student_research_projects_owner_delete
  on public.student_research_projects for delete to authenticated
  using (owner_id = auth.uid());

grant select, insert, update, delete on public.student_research_projects to authenticated;
revoke all on public.student_research_projects from anon;

create or replace function public.set_student_research_project_updated_at()
returns trigger language plpgsql set search_path = public, pg_temp as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger student_research_project_updated_at
  before update on public.student_research_projects
  for each row execute function public.set_student_research_project_updated_at();
revoke all on function public.set_student_research_project_updated_at() from public, anon, authenticated;
