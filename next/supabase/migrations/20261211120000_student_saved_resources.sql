-- Persistent, user-owned bookmarks for resources in the approved central library.
-- Additive migration: existing library records and learning history are unchanged.

create table if not exists public.student_saved_knowledge_resources (
  user_id uuid not null references auth.users(id) on delete cascade,
  resource_id uuid not null references public.knowledge_library_resources(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, resource_id)
);

create index if not exists student_saved_knowledge_resources_user_created_idx
  on public.student_saved_knowledge_resources (user_id, created_at desc);

alter table public.student_saved_knowledge_resources enable row level security;

create policy student_saved_knowledge_resources_read_own
  on public.student_saved_knowledge_resources
  for select to authenticated
  using (user_id = auth.uid());

create policy student_saved_knowledge_resources_insert_own
  on public.student_saved_knowledge_resources
  for insert to authenticated
  with check (user_id = auth.uid());

create policy student_saved_knowledge_resources_delete_own
  on public.student_saved_knowledge_resources
  for delete to authenticated
  using (user_id = auth.uid());

grant select, insert, delete on public.student_saved_knowledge_resources to authenticated;
revoke all on public.student_saved_knowledge_resources from anon;
