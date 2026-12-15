-- Persistent, owner-scoped AI research conversations for existing research projects.
create table if not exists public.student_research_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.student_research_projects(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('user','assistant')),
  content text not null check (length(trim(content)) between 1 and 20000),
  sources jsonb not null default '[]'::jsonb check (jsonb_typeof(sources)='array'),
  created_at timestamptz not null default now()
);
create index if not exists student_research_messages_project_created_idx
  on public.student_research_messages(project_id, created_at);
alter table public.student_research_messages enable row level security;
create policy student_research_messages_owner_read on public.student_research_messages
  for select to authenticated using (
    owner_id=auth.uid() and exists (
      select 1 from public.student_research_projects p
      where p.id=project_id and p.owner_id=auth.uid()
    )
  );
revoke all on public.student_research_messages from anon, authenticated;
grant select on public.student_research_messages to authenticated;
