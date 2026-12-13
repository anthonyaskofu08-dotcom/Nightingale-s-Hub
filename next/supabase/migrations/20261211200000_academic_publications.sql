-- Central publication catalogue and private student reading lists.
create table if not exists public.academic_publications (
  id uuid primary key default gen_random_uuid(),
  title text not null check (length(trim(title)) between 1 and 240),
  publication_type text not null check (publication_type in ('book','journal_article','research_paper','guideline','chapter','other')),
  authors text[] not null default '{}',
  publication_year integer check (publication_year between 1450 and 3000),
  journal_or_publisher text,
  volume text,
  issue text,
  pages text,
  doi text,
  source_url text,
  abstract text not null default '' check (length(abstract) <= 6000),
  full_text text not null default '' check (length(full_text) <= 50000),
  subject text,
  publication_status text not null default 'draft' check (publication_status in ('draft','published','withdrawn')),
  created_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz,
  check (source_url is null or source_url ~ '^https?://'),
  check (doi is null or length(doi) <= 200),
  check (publication_status <> 'published' or published_at is not null)
);
create index if not exists academic_publications_feed_idx
  on public.academic_publications (published_at desc) where publication_status = 'published';
create index if not exists academic_publications_subject_idx
  on public.academic_publications (subject, publication_type, publication_year desc);

create table if not exists public.student_saved_publications (
  student_id uuid not null references auth.users(id) on delete cascade,
  publication_id uuid not null references public.academic_publications(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (student_id, publication_id)
);
alter table public.academic_publications enable row level security;
alter table public.student_saved_publications enable row level security;

drop policy if exists academic_publications_read_published on public.academic_publications;
create policy academic_publications_read_published on public.academic_publications
  for select to authenticated using (publication_status = 'published' or public.is_global_admin());
drop policy if exists academic_publications_admin_insert on public.academic_publications;
create policy academic_publications_admin_insert on public.academic_publications
  for insert to authenticated with check (public.is_global_admin() and created_by = auth.uid());
drop policy if exists academic_publications_admin_update on public.academic_publications;
create policy academic_publications_admin_update on public.academic_publications
  for update to authenticated using (public.is_global_admin()) with check (public.is_global_admin());
drop policy if exists academic_publications_admin_delete on public.academic_publications;
create policy academic_publications_admin_delete on public.academic_publications
  for delete to authenticated using (public.is_global_admin() and publication_status <> 'published');

drop policy if exists student_saved_publications_owner_all on public.student_saved_publications;
create policy student_saved_publications_owner_all on public.student_saved_publications
  for all to authenticated using (student_id = auth.uid()) with check (
    student_id = auth.uid() and exists (
      select 1 from public.academic_publications p
      where p.id = publication_id and p.publication_status = 'published'
    )
  );
grant select, insert, update, delete on public.academic_publications to authenticated;
grant select, insert, delete on public.student_saved_publications to authenticated;
