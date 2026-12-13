-- Private storage for lecturer-created assignment briefs.
-- Existing bucket settings are preserved; settings below apply only when absent.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('assignment-files','assignment-files',false,26214400,array[
  'application/pdf','application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation'
]) on conflict(id) do nothing;

create policy assignment_brief_lecturer_upload on storage.objects
for insert to authenticated with check(
  bucket_id='assignment-files'
  and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[2]='brief'
  and lower(name) ~ '\.(pdf|doc|docx|pptx)$'
  and exists(
    select 1 from public.assignments a join public.tutor_authorizations t
      on t.tutor_user_id=auth.uid() and t.institution_id=a.institution_id and t.status='active'
      and (t.programme_id is null or t.programme_id=a.programme_id)
      and lower(trim(t.subject_name))=lower(trim(a.subject_name))
    where a.id::text=(storage.foldername(name))[1] and a.lecturer_id=auth.uid() and a.status='draft'
  )
);

create policy assignment_brief_lecturer_read on storage.objects
for select to authenticated using(
  bucket_id='assignment-files' and exists(
    select 1 from public.assignments a join public.tutor_authorizations t
      on t.tutor_user_id=auth.uid() and t.institution_id=a.institution_id and t.status='active'
      and (t.programme_id is null or t.programme_id=a.programme_id)
      and lower(trim(t.subject_name))=lower(trim(a.subject_name))
    where a.attachment_path=name
  )
);

create policy assignment_brief_student_read on storage.objects
for select to authenticated using(
  bucket_id='assignment-files' and exists(
    select 1 from public.assignments a
    where a.attachment_path=name and a.status in ('published','closed')
      and (exists(select 1 from public.student_enrolments e where e.user_id=auth.uid() and e.institution_id=a.institution_id and e.programme_id=a.programme_id and e.learning_level_id=a.learning_level_id and e.status='active' and (a.year_of_study is null or e.year_of_study=a.year_of_study))
        or exists(select 1 from public.assignment_submissions s where s.assignment_id=a.id and s.student_id=auth.uid()))
  )
);

create policy assignment_brief_lecturer_cleanup on storage.objects
for delete to authenticated using(
  bucket_id='assignment-files' and array_length(storage.foldername(name),1)=2
  and (storage.foldername(name))[2]='brief'
  and exists(select 1 from public.assignments a where a.id::text=(storage.foldername(name))[1] and a.lecturer_id=auth.uid() and a.status='draft' and a.attachment_path is distinct from name)
);
