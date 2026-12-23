-- Increase private learning upload capacity and support photo-based assignment submissions.
-- Keep all limits below the Supabase global project upload limit.

alter table public.student_materials
  drop constraint if exists student_materials_file_size_check;
alter table public.student_materials
  add constraint student_materials_file_size_check
  check (file_size > 0 and file_size <= 52428800);

alter table public.institution_teaching_materials
  drop constraint if exists institution_teaching_materials_file_size_check;
alter table public.institution_teaching_materials
  add constraint institution_teaching_materials_file_size_check
  check (file_size > 0 and file_size <= 52428800);

update storage.buckets
set file_size_limit = 52428800
where id in ('assignment-files', 'student-study-library', 'institution-teaching-materials');

update storage.buckets
set allowed_mime_types = array[
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  'image/jpeg',
  'image/png',
  'image/webp'
]
where id = 'assignment-files';
