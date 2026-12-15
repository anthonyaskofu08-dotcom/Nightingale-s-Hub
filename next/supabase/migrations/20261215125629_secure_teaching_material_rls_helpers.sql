drop policy if exists institution_teaching_materials_staff_read on public.institution_teaching_materials;
drop policy if exists institution_teaching_materials_student_read on public.institution_teaching_materials;
drop policy if exists institution_teaching_materials_read on public.institution_teaching_materials;
create policy institution_teaching_materials_read
on public.institution_teaching_materials
for select to authenticated
using (public.can_read_institution_teaching_materials(institution_id, publication_status));

revoke all on function public.can_manage_institution_teaching_materials(uuid) from public, anon;
revoke all on function public.can_read_institution_teaching_materials(uuid, text) from public, anon;
grant execute on function public.can_manage_institution_teaching_materials(uuid) to authenticated, service_role;
grant execute on function public.can_read_institution_teaching_materials(uuid, text) to authenticated, service_role;

revoke all on function public.claim_knowledge_processing_jobs(integer, uuid, uuid) from public, anon, authenticated;
grant execute on function public.claim_knowledge_processing_jobs(integer, uuid, uuid) to service_role;
