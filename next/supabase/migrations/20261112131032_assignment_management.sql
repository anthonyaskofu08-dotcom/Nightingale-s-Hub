
-- Nightingale's Hub
-- Assignment Management Foundation
-- Created: 12 November 2026

-- =====================================================
-- 1. ASSIGNMENTS
-- =====================================================

create table if not exists public.assignments (
  id uuid primary key default gen_random_uuid(),

  institution_id uuid not null
    references public.institutions(id),

  programme_id uuid not null
    references public.programmes(id),

  learning_level_id uuid not null
    references public.learning_levels(id),

  lecturer_id uuid not null
    references auth.users(id),

  title text not null
    check (length(trim(title)) between 1 and 200),

  subject_name text not null
    check (length(trim(subject_name)) between 1 and 160),

  instructions text not null
    check (length(trim(instructions)) between 1 and 20000),

  year_of_study text,

  due_at timestamptz,

  rubric jsonb not null default '[]'::jsonb,

  attachment_path text,

  allow_late_submissions boolean not null default false,

  status text not null default 'draft'
    check (status in ('draft', 'published', 'closed', 'archived')),

  published_at timestamptz,

  created_at timestamptz not null default now(),

  updated_at timestamptz not null default now()
);

create index if not exists assignments_institution_status_idx
  on public.assignments(institution_id, status);

create index if not exists assignments_class_idx
  on public.assignments(
    institution_id,
    programme_id,
    learning_level_id,
    year_of_study
  );

create index if not exists assignments_lecturer_idx
  on public.assignments(lecturer_id, created_at desc);


-- =====================================================
-- 2. STUDENT SUBMISSIONS
-- Each new attempt creates a separate record.
-- =====================================================

create table if not exists public.assignment_submissions (
  id uuid primary key default gen_random_uuid(),

  assignment_id uuid not null
    references public.assignments(id),

  student_id uuid not null
    references auth.users(id) on delete cascade,

  attempt_number integer not null default 1
    check (attempt_number >= 1),

  file_path text,

  original_file_name text,

  mime_type text,

  file_size_bytes bigint
    check (file_size_bytes is null or file_size_bytes > 0),

  submitted_text text,

  status text not null default 'submitted'
    check (status in ('submitted', 'late', 'returned', 'graded')),

  submitted_at timestamptz not null default now(),

  created_at timestamptz not null default now(),

  constraint assignment_submission_content_check
    check (
      file_path is not null
      or (
        submitted_text is not null
        and length(trim(submitted_text)) > 0
      )
    ),

  constraint assignment_submission_attempt_unique
    unique (assignment_id, student_id, attempt_number)
);

create index if not exists assignment_submissions_student_idx
  on public.assignment_submissions(student_id, submitted_at desc);

create index if not exists assignment_submissions_assignment_idx
  on public.assignment_submissions(assignment_id, submitted_at desc);


-- =====================================================
-- 3. LECTURER REVIEWS AND GRADING HISTORY
-- Reviews are retained as separate records.
-- =====================================================

create table if not exists public.assignment_reviews (
  id uuid primary key default gen_random_uuid(),

  submission_id uuid not null
    references public.assignment_submissions(id),

  reviewer_id uuid not null
    references auth.users(id),

  score numeric(7,2) not null
    check (score >= 0),

  maximum_score numeric(7,2) not null
    check (maximum_score > 0),

  feedback text not null default ''
    check (length(feedback) <= 20000),

  released_at timestamptz,

  created_at timestamptz not null default now(),

  constraint assignment_review_score_check
    check (score <= maximum_score)
);

create index if not exists assignment_reviews_submission_idx
  on public.assignment_reviews(submission_id, created_at desc);


-- =====================================================
-- 4. ROW LEVEL SECURITY
-- =====================================================

alter table public.assignments enable row level security;
alter table public.assignment_submissions enable row level security;
alter table public.assignment_reviews enable row level security;


-- =====================================================
-- 5. ASSIGNMENT ACCESS
-- =====================================================

create policy assignments_student_read
on public.assignments
for select
to authenticated
using (
  status in ('published', 'closed')
  and exists (
    select 1
    from public.student_enrolments e
    where e.user_id = auth.uid()
      and e.institution_id = assignments.institution_id
      and e.programme_id = assignments.programme_id
      and e.learning_level_id = assignments.learning_level_id
      and e.status = 'active'
      and (
        assignments.year_of_study is null
        or assignments.year_of_study = e.year_of_study
      )
  )
);

create policy assignments_lecturer_read
on public.assignments
for select
to authenticated
using (
  exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = auth.uid()
      and ta.institution_id = assignments.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = assignments.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(assignments.subject_name))
  )
);

create policy assignments_lecturer_insert
on public.assignments
for insert
to authenticated
with check (
  lecturer_id = auth.uid()
  and exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = auth.uid()
      and ta.institution_id = assignments.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = assignments.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(assignments.subject_name))
  )
);

create policy assignments_lecturer_update
on public.assignments
for update
to authenticated
using (
  lecturer_id = auth.uid()
  and exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = auth.uid()
      and ta.institution_id = assignments.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = assignments.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(assignments.subject_name))
  )
)
with check (
  lecturer_id = auth.uid()
  and exists (
    select 1
    from public.tutor_authorizations ta
    where ta.tutor_user_id = auth.uid()
      and ta.institution_id = assignments.institution_id
      and ta.status = 'active'
      and (
        ta.programme_id is null
        or ta.programme_id = assignments.programme_id
      )
      and lower(trim(ta.subject_name)) =
          lower(trim(assignments.subject_name))
  )
);

create policy assignments_institution_admin_read
on public.assignments
for select
to authenticated
using (
  public.is_active_institution_admin(institution_id)
  or public.is_global_admin()
);

create policy assignments_institution_admin_manage
on public.assignments
for all
to authenticated
using (
  public.is_active_institution_admin(institution_id)
  or public.is_global_admin()
)
with check (
  public.is_active_institution_admin(institution_id)
  or public.is_global_admin()
);


-- =====================================================
-- 6. SUBMISSION ACCESS
-- =====================================================

create policy submissions_student_read
on public.assignment_submissions
for select
to authenticated
using (
  student_id = auth.uid()
);

create policy submissions_student_insert
on public.assignment_submissions
for insert
to authenticated
with check (
  student_id = auth.uid()
  and exists (
    select 1
    from public.assignments a
    join public.student_enrolments e
      on e.user_id = auth.uid()
     and e.institution_id = a.institution_id
     and e.programme_id = a.programme_id
     and e.learning_level_id = a.learning_level_id
     and e.status = 'active'
     and (
       a.year_of_study is null
       or a.year_of_study = e.year_of_study
     )
    where a.id = assignment_submissions.assignment_id
      and a.status = 'published'
      and (
        a.due_at is null
        or a.due_at >= now()
        or a.allow_late_submissions = true
      )
  )
);

create policy submissions_lecturer_read
on public.assignment_submissions
for select
to authenticated
using (
  exists (
    select 1
    from public.assignments a
    join public.tutor_authorizations ta
      on ta.institution_id = a.institution_id
     and ta.tutor_user_id = auth.uid()
     and ta.status = 'active'
     and (
       ta.programme_id is null
       or ta.programme_id = a.programme_id
     )
     and lower(trim(ta.subject_name)) =
         lower(trim(a.subject_name))
    where a.id = assignment_submissions.assignment_id
  )
);

create policy submissions_admin_read
on public.assignment_submissions
for select
to authenticated
using (
  exists (
    select 1
    from public.assignments a
    where a.id = assignment_submissions.assignment_id
      and (
        public.is_active_institution_admin(a.institution_id)
        or public.is_global_admin()
      )
  )
);


-- =====================================================
-- 7. REVIEW AND FEEDBACK ACCESS
-- =====================================================

create policy reviews_lecturer_read
on public.assignment_reviews
for select
to authenticated
using (
  exists (
    select 1
    from public.assignment_submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.tutor_authorizations ta
      on ta.institution_id = a.institution_id
     and ta.tutor_user_id = auth.uid()
     and ta.status = 'active'
     and (
       ta.programme_id is null
       or ta.programme_id = a.programme_id
     )
     and lower(trim(ta.subject_name)) =
         lower(trim(a.subject_name))
    where s.id = assignment_reviews.submission_id
  )
);

create policy reviews_lecturer_insert
on public.assignment_reviews
for insert
to authenticated
with check (
  reviewer_id = auth.uid()
  and exists (
    select 1
    from public.assignment_submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.tutor_authorizations ta
      on ta.institution_id = a.institution_id
     and ta.tutor_user_id = auth.uid()
     and ta.status = 'active'
     and (
       ta.programme_id is null
       or ta.programme_id = a.programme_id
     )
     and lower(trim(ta.subject_name)) =
         lower(trim(a.subject_name))
    where s.id = assignment_reviews.submission_id
  )
);

create policy reviews_student_read_released
on public.assignment_reviews
for select
to authenticated
using (
  released_at is not null
  and exists (
    select 1
    from public.assignment_submissions s
    where s.id = assignment_reviews.submission_id
      and s.student_id = auth.uid()
  )
);

create policy reviews_admin_read
on public.assignment_reviews
for select
to authenticated
using (
  exists (
    select 1
    from public.assignment_submissions s
    join public.assignments a on a.id = s.assignment_id
    where s.id = assignment_reviews.submission_id
      and (
        public.is_active_institution_admin(a.institution_id)
        or public.is_global_admin()
      )
  )
);


-- =====================================================
-- 8. TABLE PERMISSIONS
-- Keep permissions narrow and explicit.
-- =====================================================

revoke all on table
  public.assignments,
  public.assignment_submissions,
  public.assignment_reviews
from anon, authenticated;

grant select, insert, update
on public.assignments
to authenticated;

grant select, insert
on public.assignment_submissions
to authenticated;

grant select, insert
on public.assignment_reviews
to authenticated;

-- No public access.

-- =====================================================
-- 9. CONTROLLED SUBMISSION NUMBERING AND LATE STATUS
-- =====================================================

create or replace function public.prepare_assignment_submission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assignment_deadline timestamptz;
  late_allowed boolean;
begin
  if new.student_id <> auth.uid() then
    raise exception 'You can only submit your own assignment.';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(
      new.assignment_id::text || ':' || new.student_id::text,
      0
    )
  );

  select a.due_at, a.allow_late_submissions
  into assignment_deadline, late_allowed
  from public.assignments a
  where a.id = new.assignment_id
    and a.status = 'published';

  if not found then
    raise exception 'This assignment is not available for submission.';
  end if;

  if assignment_deadline is not null
     and now() > assignment_deadline
     and not late_allowed then
    raise exception 'The submission deadline has passed.';
  end if;

  select coalesce(max(s.attempt_number), 0) + 1
  into new.attempt_number
  from public.assignment_submissions s
  where s.assignment_id = new.assignment_id
    and s.student_id = new.student_id;

  new.submitted_at := now();

  if assignment_deadline is not null
     and now() > assignment_deadline then
    new.status := 'late';
  else
    new.status := 'submitted';
  end if;

  return new;
end;
$$;

create trigger assignment_submission_prepare
before insert on public.assignment_submissions
for each row
execute function public.prepare_assignment_submission();


-- =====================================================
-- 10. PREVENT DIRECT GRADE RELEASE ON INSERT
-- =====================================================

drop policy if exists reviews_lecturer_insert
on public.assignment_reviews;

create policy reviews_lecturer_insert
on public.assignment_reviews
for insert
to authenticated
with check (
  reviewer_id = auth.uid()
  and released_at is null
  and exists (
    select 1
    from public.assignment_submissions s
    join public.assignments a on a.id = s.assignment_id
    join public.tutor_authorizations ta
      on ta.institution_id = a.institution_id
     and ta.tutor_user_id = auth.uid()
     and ta.status = 'active'
     and (
       ta.programme_id is null
       or ta.programme_id = a.programme_id
     )
     and lower(trim(ta.subject_name)) =
         lower(trim(a.subject_name))
    where s.id = assignment_reviews.submission_id
  )
);


-- =====================================================
-- 11. CONTROLLED GRADE RELEASE
-- =====================================================

create or replace function public.release_assignment_review(
  p_review_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  update public.assignment_reviews r
  set released_at = now()
  where r.id = p_review_id
    and r.reviewer_id = auth.uid()
    and r.released_at is null
    and exists (
      select 1
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      join public.tutor_authorizations ta
        on ta.institution_id = a.institution_id
       and ta.tutor_user_id = auth.uid()
       and ta.status = 'active'
       and (
         ta.programme_id is null
         or ta.programme_id = a.programme_id
       )
       and lower(trim(ta.subject_name)) =
           lower(trim(a.subject_name))
      where s.id = r.submission_id
    );

  if not found then
    raise exception 'Review not found or you are not authorised to release it.';
  end if;
end;
$$;

revoke all on function public.release_assignment_review(uuid)
from public, anon;

grant execute on function public.release_assignment_review(uuid)
to authenticated;


-- =====================================================
-- 12. SECURE TRIGGER FUNCTION PERMISSIONS
-- =====================================================

revoke all on function public.prepare_assignment_submission()
from public, anon, authenticated;


-- =====================================================
-- 13. RETURN SUBMISSION FOR CORRECTIONS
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
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  if p_feedback is null or length(trim(p_feedback)) = 0 then
    raise exception 'Feedback is required when returning work.';
  end if;

  update public.assignment_submissions s
  set status = 'returned',
      updated_at = now()
  where s.id = p_submission_id
    and s.status in ('submitted', 'late')
    and exists (
      select 1
      from public.assignments a
      join public.tutor_authorizations ta
        on ta.institution_id = a.institution_id
       and ta.tutor_user_id = auth.uid()
       and ta.status = 'active'
       and (
         ta.programme_id is null
         or ta.programme_id = a.programme_id
       )
       and lower(trim(ta.subject_name)) =
           lower(trim(a.subject_name))
      where a.id = s.assignment_id
    );

  if not found then
    raise exception 'Submission not found or you are not authorised to return it.';
  end if;

  insert into public.assignment_reviews (
    submission_id,
    reviewer_id,
    feedback
  )
  values (
    p_submission_id,
    auth.uid(),
    trim(p_feedback)
  );
end;
$$;

revoke all on function public.return_assignment_submission(uuid, text)
from public, anon;

grant execute on function public.return_assignment_submission(uuid, text)
to authenticated;


-- =====================================================
-- 14. UPDATE SUBMISSION STATUS WHEN GRADE IS RELEASED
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
  target_submission_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  update public.assignment_reviews r
  set released_at = now()
  where r.id = p_review_id
    and r.reviewer_id = auth.uid()
    and r.released_at is null
    and exists (
      select 1
      from public.assignment_submissions s
      join public.assignments a on a.id = s.assignment_id
      join public.tutor_authorizations ta
        on ta.institution_id = a.institution_id
       and ta.tutor_user_id = auth.uid()
       and ta.status = 'active'
       and (
         ta.programme_id is null
         or ta.programme_id = a.programme_id
       )
       and lower(trim(ta.subject_name)) =
           lower(trim(a.subject_name))
      where s.id = r.submission_id
    )
  returning r.submission_id into target_submission_id;

  if not found then
    raise exception 'Review not found or you are not authorised to release it.';
  end if;

  update public.assignment_submissions
  set status = 'graded',
      updated_at = now()
  where id = target_submission_id;
end;
$$;

revoke all on function public.release_assignment_review(uuid)
from public, anon;

grant execute on function public.release_assignment_review(uuid)
to authenticated;


-- =====================================================
-- 15. PREVENT STUDENTS FROM RESUBMITTING UNLESS RETURNED
-- =====================================================

drop policy if exists submissions_student_insert
on public.assignment_submissions;

create policy submissions_student_insert
on public.assignment_submissions
for insert
to authenticated
with check (
  student_id = auth.uid()
  and exists (
    select 1
    from public.assignments a
    join public.student_enrolments e
      on e.user_id = auth.uid()
     and e.institution_id = a.institution_id
     and e.programme_id = a.programme_id
     and e.learning_level_id = a.learning_level_id
     and e.status = 'active'
     and (
       a.year_of_study is null
       or e.year_of_study = a.year_of_study
     )
    where a.id = assignment_submissions.assignment_id
      and a.status = 'published'
      and (
        a.due_at is null
        or now() <= a.due_at
        or a.allow_late_submissions = true
      )
      and (
        not exists (
          select 1
          from public.assignment_submissions previous
          where previous.assignment_id = a.id
            and previous.student_id = auth.uid()
        )
        or exists (
          select 1
          from public.assignment_submissions previous
          where previous.assignment_id = a.id
            and previous.student_id = auth.uid()
            and previous.status = 'returned'
        )
      )
  )
);

-- Make correction feedback immediately visible to the student.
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
  target_submission_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication is required.';
  end if;

  if p_feedback is null or length(trim(p_feedback)) = 0 then
    raise exception 'Feedback is required.';
  end if;

  update public.assignment_submissions s
  set status = 'returned',
      updated_at = now()
  where s.id = p_submission_id
    and s.status in ('submitted', 'late')
    and exists (
      select 1
      from public.assignments a
      join public.tutor_authorizations ta
        on ta.institution_id = a.institution_id
       and ta.tutor_user_id = auth.uid()
       and ta.status = 'active'
       and (ta.programme_id is null or ta.programme_id = a.programme_id)
       and lower(trim(ta.subject_name)) = lower(trim(a.subject_name))
      where a.id = s.assignment_id
    )
  returning s.id into target_submission_id;

  if not found then
    raise exception 'Submission not found or you are not authorised.';
  end if;

  insert into public.assignment_reviews (
    submission_id, reviewer_id, feedback, released_at
  )
  values (
    target_submission_id, auth.uid(), trim(p_feedback), now()
  );
end;
$$;

revoke all on function public.return_assignment_submission(uuid, text)
from public, anon;

grant execute on function public.return_assignment_submission(uuid, text)
to authenticated;

-- =========================================================
-- SECTION 16: PRIVATE ASSIGNMENT FILE STORAGE SECURITY
-- =========================================================

-- Students can upload files only into their own folder
-- for an assignment they are actively enrolled in.

DROP POLICY IF EXISTS "assignment_files_student_upload"
ON storage.objects;

CREATE POLICY "assignment_files_student_upload"
ON storage.objects
FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'assignment-files'
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND EXISTS (
    SELECT 1
    FROM public.assignments a
    JOIN public.student_enrolments e
      ON e.user_id = auth.uid()
     AND e.institution_id = a.institution_id
     AND e.programme_id = a.programme_id
     AND e.learning_level_id = a.learning_level_id
     AND e.status = 'active'
    WHERE a.id::text = (storage.foldername(name))[1]
      AND a.status = 'published'
      AND (
        a.year_of_study IS NULL
        OR e.year_of_study = a.year_of_study
      )
      AND (
        a.due_at IS NULL
        OR now() <= a.due_at
        OR a.allow_late_submissions = true
      )
  )
);

-- Students can read only files belonging to their own
-- recorded submissions.

DROP POLICY IF EXISTS "assignment_files_student_read"
ON storage.objects;

CREATE POLICY "assignment_files_student_read"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'assignment-files'
  AND EXISTS (
    SELECT 1
    FROM public.assignment_submissions s
    WHERE s.file_path = name
      AND s.student_id = auth.uid()
  )
);

-- Authorised lecturers can read files submitted for
-- assignments they are authorised to teach.

DROP POLICY IF EXISTS "assignment_files_lecturer_read"
ON storage.objects;

CREATE POLICY "assignment_files_lecturer_read"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'assignment-files'
  AND EXISTS (
    SELECT 1
    FROM public.assignment_submissions s
    JOIN public.assignments a
      ON a.id = s.assignment_id
    JOIN public.tutor_authorizations ta
      ON ta.institution_id = a.institution_id
     AND ta.tutor_user_id = auth.uid()
     AND ta.status = 'active'
     AND (
       ta.programme_id IS NULL
       OR ta.programme_id = a.programme_id
     )
     AND lower(trim(ta.subject_name)) =
         lower(trim(a.subject_name))
    WHERE s.file_path = name
  )
);

-- Active institution administrators and global
-- administrators can read files within their authority.

DROP POLICY IF EXISTS "assignment_files_admin_read"
ON storage.objects;

CREATE POLICY "assignment_files_admin_read"
ON storage.objects
FOR SELECT
TO authenticated
USING (
  bucket_id = 'assignment-files'
  AND EXISTS (
    SELECT 1
    FROM public.assignment_submissions s
    JOIN public.assignments a
      ON a.id = s.assignment_id
    WHERE s.file_path = name
      AND (
        public.is_global_admin()
        OR public.is_active_institution_admin(a.institution_id)
      )
  )
);

-- Permit a student to clean up an uploaded file if the
-- submission database insert failed. Do not permit deletion
-- after the file has become a recorded submission.

DROP POLICY IF EXISTS "assignment_files_student_cleanup"
ON storage.objects;

CREATE POLICY "assignment_files_student_cleanup"
ON storage.objects
FOR DELETE
TO authenticated
USING (
  bucket_id = 'assignment-files'
  AND (storage.foldername(name))[2] = auth.uid()::text
  AND NOT EXISTS (
    SELECT 1
    FROM public.assignment_submissions s
    WHERE s.file_path = name
  )
);

-- No public access and no general update policy are added.
-- =========================================================
