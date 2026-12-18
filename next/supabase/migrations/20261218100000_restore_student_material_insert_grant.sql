-- Restore the authenticated insert privilege required by student material uploads.
-- Row ownership remains enforced by student_materials_owner_insert RLS.
-- This does not grant access to another student's materials.

begin;

grant insert on table public.student_materials to authenticated;

commit;
