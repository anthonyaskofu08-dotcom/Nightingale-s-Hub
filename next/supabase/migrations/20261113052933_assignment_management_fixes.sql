
-- Nightingale's Hub
-- Assignment Management Corrections
-- Created: 13 November 2026
-- Purpose: Align assignment schema with the frontend repository.
-- Apply only after reviewing the original assignment migration.

-- =====================================================
-- 1. ALIGN SUBMISSION COLUMN NAMES
-- =====================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_submissions'
      and column_name = 'original_file_name'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_submissions'
      and column_name = 'original_filename'
  ) then
    alter table public.assignment_submissions
      rename column original_file_name to original_filename;
  end if;

  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_submissions'
      and column_name = 'file_size_bytes'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_submissions'
      and column_name = 'file_size'
  ) then
    alter table public.assignment_submissions
      rename column file_size_bytes to file_size;
  end if;

  if not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_submissions'
      and column_name = 'updated_at'
  ) then
    alter table public.assignment_submissions
      add column updated_at timestamptz not null default now();
  end if;
end $$;

-- =====================================================
-- 2. ALIGN REVIEW SCORE COLUMN AND CONSTRAINT
-- =====================================================

do $$
begin
  if exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_reviews'
      and column_name = 'maximum_score'
  ) and not exists (
    select 1 from information_schema.columns
    where table_schema = 'public'
      and table_name = 'assignment_reviews'
      and column_name = 'max_score'
  ) then
    alter table public.assignment_reviews
      rename column maximum_score to max_score;
  end if;
end $$;

alter table public.assignment_reviews
  alter column score drop not null,
  alter column max_score drop not null;

-- Drop the exact constraint created by the original migration.
alter table public.assignment_reviews
  drop constraint if exists assignment_review_score_check;

-- Also remove the alternate name in case it exists.
alter table public.assignment_reviews
  drop constraint if exists assignment_reviews_score_check;

alter table public.assignment_reviews
  add constraint assignment_review_score_check
  check (
    (score is null or score >= 0)
    and
    (max_score is null or max_score > 0)
    and
    (
      score is null
      or max_score is null
      or score <= max_score
    )
  );

-- =====================================================
-- 3. KEEP SUBMISSION UPDATED_AT CURRENT
-- =====================================================

create or replace function public.set_assignment_submission_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists assignment_submission_updated_at
  on public.assignment_submissions;

create trigger assignment_submission_updated_at
before update on public.assignment_submissions
for each row
execute function public.set_assignment_submission_updated_at();

revoke all on function public.set_assignment_submission_updated_at()
  from public, anon, authenticated;

-- =====================================================
-- 4. CORRECT RESUBMISSION RULE
-- Only the latest returned attempt permits resubmission.
-- =====================================================

drop policy if exists submissions_student_insert
  on public.assignment_submissions;

create policy submissions_student_insert
on public.assignment_submissions
for insert
to authenticated
with check (
  student_id = (select auth.uid())
  and exists (
    select 1
    from public.assignments a
    join public.student_enrolments e
      on e.institution_id = a.institution_id
     and e.programme_id = a.programme_id
     and e.learning_level_id = a.learning_level_id
    where a.id = assignment_submissions.assignment_id
      and a.status = 'published'
      and e.user_id = (select auth.uid())
      and e.status = 'active'
      and (
        a.year_of_study is null
        or e.year_of_study = a.year_of_study
      )
      and (
        a.due_at is null
        or a.due_at >= now()
        or a.allow_late_submissions = true
      )
  )
  and (
    not exists (
      select 1
      from public.assignment_submissions previous
      where previous.assignment_id = assignment_submissions.assignment_id
        and previous.student_id = (select auth.uid())
    )
    or exists (
      select 1
      from public.assignment_submissions latest
      where latest.assignment_id = assignment_submissions.assignment_id
        and latest.student_id = (select auth.uid())
        and latest.status = 'returned'
        and latest.attempt_number = (
          select max(previous.attempt_number)
          from public.assignment_submissions previous
          where previous.assignment_id = assignment_submissions.assignment_id
            and previous.student_id = (select auth.uid())
        )
    )
  )
);

-- =====================================================
-- 5. RETURN SUBMISSION FOR CORRECTIONS
-- =====================================================

create or replace function public.return_assignment_submission(
  p_submission_id uuid,
  p_feedback text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_submission record;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  if p_feedback is null or length(trim(p_feedback)) = 0 then
    raise exception 'Feedback is required when returning work';
  end if;

  select
    s.id,
    s.status,
    a.institution_id,
    a.programme_id,
    a.subject_name
  into v_submission
  from public.assignment_submissions s
  join public.assignments a
    on a.id = s.assignment_id
  where s.id = p_submission_id
  for update of s;

  if not found then
    raise exception 'Submission not found';
  end if;

  if v_submission.status not in ('submitted', 'late') then
    raise exception 'Only submitted work can be returned';
  end if;

  if not exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = v_user_id
      and ta.institution_id = v_submission.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = v_submission.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(v_submission.subject_name))
  ) and not public.is_active_institution_admin(
    v_submission.institution_id
  ) and not public.is_global_admin() then
    raise exception 'You are not authorised to return this submission';
  end if;

  update public.assignment_submissions
  set status = 'returned'
  where id = p_submission_id;

  insert into public.assignment_reviews (
    submission_id,
    reviewer_id,
    feedback,
    released_at
  )
  values (
    p_submission_id,
    v_user_id,
    trim(p_feedback),
    now()
  );
end;
$$;

revoke all on function public.return_assignment_submission(uuid, text)
  from public, anon;

grant execute on function public.return_assignment_submission(uuid, text)
  to authenticated;

-- =====================================================
-- 6. CONTROLLED GRADE RELEASE
-- =====================================================

create or replace function public.release_assignment_review(
  p_review_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_review record;
begin
  if v_user_id is null then
    raise exception 'Authentication required';
  end if;

  select
    r.id,
    r.submission_id,
    r.reviewer_id,
    r.score,
    r.max_score,
    a.institution_id,
    a.programme_id,
    a.subject_name
  into v_review
  from public.assignment_reviews r
  join public.assignment_submissions s
    on s.id = r.submission_id
  join public.assignments a
    on a.id = s.assignment_id
  where r.id = p_review_id
  for update of r;

  if not found then
    raise exception 'Review not found';
  end if;

  if v_review.reviewer_id <> v_user_id then
    raise exception 'Only the reviewer can release this review';
  end if;

  if v_review.released_at is not null then
    raise exception 'This review has already been released';
  end if;

  if v_review.score is null or v_review.max_score is null then
    raise exception 'A graded review requires a score and maximum score';
  end if;

  if not exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = v_user_id
      and ta.institution_id = v_review.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = v_review.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(v_review.subject_name))
  ) then
    raise exception 'You are not authorised to release this grade';
  end if;

  update public.assignment_reviews
  set released_at = now()
  where id = p_review_id;

  update public.assignment_submissions
  set status = 'graded'
  where id = v_review.submission_id;
end;
$$;

revoke all on function public.release_assignment_review(uuid)
  from public, anon;

grant execute on function public.release_assignment_review(uuid)
  to authenticated;

-- =====================================================
-- 7. STORAGE UPLOAD RESTRICTIONS
-- =====================================================

drop policy if exists assignment_files_student_upload
  on storage.objects;

drop policy if exists "assignment_files_student_upload"
  on storage.objects;

create policy assignment_files_student_upload
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'assignment-files'
  and array_length(storage.foldername(name), 1) = 2
  and (storage.foldername(name))[2] = (select auth.uid())::text
  and lower(name) ~ '\.(pdf|doc|docx)$'
  and exists (
    select 1
    from public.assignments a
    join public.student_enrolments e
      on e.institution_id = a.institution_id
     and e.programme_id = a.programme_id
     and e.learning_level_id = a.learning_level_id
    where a.id = ((storage.foldername(name))[1])::uuid
      and a.status = 'published'
      and e.user_id = (select auth.uid())
      and e.status = 'active'
      and (
        a.year_of_study is null
        or e.year_of_study = a.year_of_study
      )
      and (
        a.due_at is null
        or a.due_at >= now()
        or a.allow_late_submissions = true
      )
  )
);

-- =====================================================
-- END OF ASSIGNMENT MANAGEMENT CORRECTIONS
-- =====================================================
