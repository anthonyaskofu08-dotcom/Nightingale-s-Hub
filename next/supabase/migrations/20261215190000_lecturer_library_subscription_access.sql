-- Individual lecturer access to central Nightingale Library notes is paid.
-- Institutional teaching materials remain governed by their separate RLS boundary.
-- Global administrators retain access for platform governance.

begin;

drop policy if exists "Users can read published knowledge resources"
  on public.knowledge_library_resources;

create policy "Users can read published knowledge resources"
  on public.knowledge_library_resources
  for select
  to authenticated
  using (
    publication_status = 'published'
    and (
      public.is_global_admin()
      or not exists (
        select 1
        from public.role_assignments ra
        where ra.user_id = auth.uid()
          and ra.status = 'active'
          and ra.role in ('lecturer', 'tutor', 'independent_lecturer')
      )
      or exists (
        select 1
        from public.student_platform_subscriptions s
        where s.student_id = auth.uid()
          and s.status = 'active'
          and (s.starts_at is null or s.starts_at <= now())
          and (s.ends_at is null or s.ends_at > now())
      )
    )
  );

commit;
