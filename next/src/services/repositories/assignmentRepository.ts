
import { requireSupabase } from '../supabase/client';

export const MAX_ASSIGNMENT_FILE_SIZE = 10 * 1024 * 1024;
export const ASSIGNMENT_STORAGE_BUCKET = 'assignment-files';

const ALLOWED_FILE_EXTENSIONS = ['pdf', 'doc', 'docx'];

const ALLOWED_MIME_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export type AssignmentStatus =
  | 'draft'
  | 'published'
  | 'closed'
  | 'archived';

export type SubmissionStatus =
  | 'submitted'
  | 'late'
  | 'returned'
  | 'graded';

export interface Assignment {
  id: string;
  institution_id: string;
  programme_id: string;
  learning_level_id: string;
  lecturer_id: string;
  title: string;
  subject_name: string;
  instructions: string;
  year_of_study: string | null;
  due_at: string | null;
  rubric: Record<string, unknown> | null;
  attachment_path: string | null;
  allow_late_submissions: boolean;
  status: AssignmentStatus;
  published_at: string | null;
  created_at: string;
  updated_at: string;
}

export interface AssignmentSubmission {
  id: string;
  assignment_id: string;
  student_id: string;
  attempt_number: number;
  file_path: string | null;
  original_filename: string | null;
  mime_type: string | null;
  file_size: number | null;
  submitted_text: string | null;
  status: SubmissionStatus;
  submitted_at: string;
  created_at: string;
  updated_at: string;
}

export interface AssignmentReview {
  id: string;
  submission_id: string;
  reviewer_id: string;
  score: number | null;
  max_score: number | null;
  feedback: string | null;
  released_at: string | null;
  created_at: string;
}

export interface CreateAssignmentInput {
  institution_id: string;
  programme_id: string;
  learning_level_id: string;
  title: string;
  subject_name: string;
  instructions: string;
  year_of_study?: string | null;
  due_at?: string | null;
  rubric?: Record<string, unknown> | null;
  attachment_path?: string | null;
  allow_late_submissions?: boolean;
}

export interface SubmitAssignmentInput {
  assignment_id: string;
  file?: File | null;
  file_path?: string | null;
  original_filename?: string | null;
  mime_type?: string | null;
  file_size?: number | null;
  submitted_text?: string | null;
}

export interface GradeAssignmentInput {
  submission_id: string;
  score: number;
  max_score: number;
  feedback?: string | null;
  release?: boolean;
}

async function getCurrentUserId(): Promise<string> {
  const supabase = requireSupabase();
  const { data, error } = await supabase.auth.getUser();

  if (error) throw error;

  if (!data.user) {
    throw new Error('Please sign in to continue.');
  }

  return data.user.id;
}

function validateAssignmentFile(file: File): void {
  if (file.size <= 0) {
    throw new Error('The selected document is empty.');
  }

  if (file.size > MAX_ASSIGNMENT_FILE_SIZE) {
    throw new Error('The document must not exceed 10 MB.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase();

  if (!extension || !ALLOWED_FILE_EXTENSIONS.includes(extension)) {
    throw new Error('Only PDF, DOC and DOCX documents are accepted.');
  }

  if (file.type && !ALLOWED_MIME_TYPES.includes(file.type)) {
    throw new Error('The selected document has an unsupported file type.');
  }
}

function safeFilename(filename: string): string {
  return filename
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9._-]/g, '_')
    .replace(/_+/g, '_')
    .slice(-150);
}

export const assignmentRepository = {
  // -----------------------------------------
  // LECTURER: CREATE ASSIGNMENT
  // -----------------------------------------

  async createAssignment(
    input: CreateAssignmentInput
  ): Promise<Assignment> {
    const supabase = requireSupabase();
    const lecturerId = await getCurrentUserId();

    const { data, error } = await supabase
      .from('assignments')
      .insert({
        ...input,
        lecturer_id: lecturerId,
        status: 'draft',
      })
      .select('*')
      .single();

    if (error) throw error;

    return data as Assignment;
  },

  // -----------------------------------------
  // LECTURER: PUBLISH ASSIGNMENT
  // -----------------------------------------

  async publishAssignment(id: string): Promise<Assignment> {
    const supabase = requireSupabase();

    const { data, error } = await supabase
      .from('assignments')
      .update({
        status: 'published',
        published_at: new Date().toISOString(),
      })
      .eq('id', id)
      .eq('status', 'draft')
      .select('*')
      .single();

    if (error) throw error;

    return data as Assignment;
  },

  // -----------------------------------------
  // LECTURER: LIST OWN ASSIGNMENTS
  // -----------------------------------------

  async listLecturerAssignments(): Promise<Assignment[]> {
    const supabase = requireSupabase();
    const lecturerId = await getCurrentUserId();

    const { data, error } = await supabase
      .from('assignments')
      .select('*')
      .eq('lecturer_id', lecturerId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data ?? []) as Assignment[];
  },

  // -----------------------------------------
  // STUDENT: LIST AVAILABLE ASSIGNMENTS
  // -----------------------------------------

  async listStudentAssignments(): Promise<Assignment[]> {
    const supabase = requireSupabase();

    const { data, error } = await supabase
      .from('assignments')
      .select('*')
      .in('status', ['published', 'closed'])
      .order('due_at', {
        ascending: true,
        nullsFirst: false,
      });

    if (error) throw error;

    return (data ?? []) as Assignment[];
  },

  // -----------------------------------------
  // STUDENT: SUBMIT ASSIGNMENT
  // -----------------------------------------

  async submitAssignment(
    input: SubmitAssignmentInput
  ): Promise<AssignmentSubmission> {
    const supabase = requireSupabase();
    const studentId = await getCurrentUserId();

    const text = input.submitted_text?.trim() || null;
    const file = input.file ?? null;

    if (!file && !text) {
      throw new Error('Attach a document or enter your assignment text.');
    }

    let uploadedPath: string | null = null;

    if (file) {
      validateAssignmentFile(file);

      const filename = safeFilename(file.name);
      const uniqueFilename = `${crypto.randomUUID()}-${filename}`;

      uploadedPath =
        `${input.assignment_id}/${studentId}/${uniqueFilename}`;

      const { error: uploadError } = await supabase.storage
        .from(ASSIGNMENT_STORAGE_BUCKET)
        .upload(uploadedPath, file, {
          cacheControl: '3600',
          upsert: false,
          contentType: file.type || undefined,
        });

      if (uploadError) throw uploadError;
    }

    const { data, error } = await supabase
      .from('assignment_submissions')
      .insert({
        assignment_id: input.assignment_id,
        student_id: studentId,
        file_path: uploadedPath ?? input.file_path ?? null,
        original_filename: file?.name ?? input.original_filename ?? null,
        mime_type: file?.type ?? input.mime_type ?? null,
        file_size: file?.size ?? input.file_size ?? null,
        submitted_text: text,
      })
      .select('*')
      .single();

    if (error) {
      if (uploadedPath) {
        await supabase.storage
          .from(ASSIGNMENT_STORAGE_BUCKET)
          .remove([uploadedPath]);
      }

      throw error;
    }

    return data as AssignmentSubmission;
  },

  // -----------------------------------------
  // STUDENT: VIEW OWN SUBMISSIONS
  // -----------------------------------------

  async listMySubmissions(): Promise<AssignmentSubmission[]> {
    const supabase = requireSupabase();
    const studentId = await getCurrentUserId();

    const { data, error } = await supabase
      .from('assignment_submissions')
      .select('*')
      .eq('student_id', studentId)
      .order('submitted_at', { ascending: false });

    if (error) throw error;

    return (data ?? []) as AssignmentSubmission[];
  },

  // -----------------------------------------
  // STUDENT: VIEW RELEASED FEEDBACK AND GRADES
  // -----------------------------------------

  async listMyReleasedReviews(
    submissionIds: string[]
  ): Promise<AssignmentReview[]> {
    if (submissionIds.length === 0) return [];

    const supabase = requireSupabase();

    const { data, error } = await supabase
      .from('assignment_reviews')
      .select('*')
      .in('submission_id', submissionIds)
      .not('released_at', 'is', null)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data ?? []) as AssignmentReview[];
  },

  // -----------------------------------------
  // LECTURER: VIEW SUBMISSIONS FOR AN ASSIGNMENT
  // -----------------------------------------

  async listAssignmentSubmissions(
    assignmentId: string
  ): Promise<AssignmentSubmission[]> {
    const supabase = requireSupabase();

    const { data, error } = await supabase
      .from('assignment_submissions')
      .select('*')
      .eq('assignment_id', assignmentId)
      .order('submitted_at', { ascending: false });

    if (error) throw error;

    return (data ?? []) as AssignmentSubmission[];
  },

  // -----------------------------------------
  // LECTURER: VIEW REVIEWS FOR A SUBMISSION
  // -----------------------------------------

  async listSubmissionReviews(
    submissionId: string
  ): Promise<AssignmentReview[]> {
    const supabase = requireSupabase();

    const { data, error } = await supabase
      .from('assignment_reviews')
      .select('*')
      .eq('submission_id', submissionId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data ?? []) as AssignmentReview[];
  },

  // -----------------------------------------
  // LECTURER: DOWNLOAD A SUBMISSION
  // -----------------------------------------

  async getSubmissionDownloadUrl(
    filePath: string
  ): Promise<string> {
    const supabase = requireSupabase();

    const { data, error } = await supabase.storage
      .from(ASSIGNMENT_STORAGE_BUCKET)
      .createSignedUrl(filePath, 300);

    if (error) throw error;

    return data.signedUrl;
  },

  // -----------------------------------------
  // LECTURER: GRADE A SUBMISSION
  // -----------------------------------------

  async gradeSubmission(
    input: GradeAssignmentInput
  ): Promise<AssignmentReview> {
    const supabase = requireSupabase();
    const reviewerId = await getCurrentUserId();

    if (
      !Number.isFinite(input.score) ||
      !Number.isFinite(input.max_score) ||
      input.score < 0 ||
      input.max_score <= 0 ||
      input.score > input.max_score
    ) {
      throw new Error('Please enter a valid score and maximum mark.');
    }

    const { data, error } = await supabase
      .from('assignment_reviews')
      .insert({
        submission_id: input.submission_id,
        reviewer_id: reviewerId,
        score: input.score,
        max_score: input.max_score,
        feedback: input.feedback?.trim() || null,
        released_at: null,
      })
      .select('*')
      .single();

    if (error) throw error;

    if (input.release) {
      await this.releaseGrade(data.id);

      const { data: releasedReview, error: releaseError } = await supabase
        .from('assignment_reviews')
        .select('*')
        .eq('id', data.id)
        .single();

      if (releaseError) throw releaseError;

      return releasedReview as AssignmentReview;
    }

    return data as AssignmentReview;
  },

  // -----------------------------------------
  // LECTURER: RELEASE GRADE TO STUDENT
  // -----------------------------------------

  async releaseGrade(reviewId: string): Promise<void> {
    const supabase = requireSupabase();

    const { error } = await supabase.rpc(
      'release_assignment_review',
      { p_review_id: reviewId }
    );

    if (error) throw error;
  },

  // -----------------------------------------
  // LECTURER: RETURN WORK FOR CORRECTIONS
  // -----------------------------------------

  async returnSubmission(
    submissionId: string,
    feedback: string
  ): Promise<void> {
    const supabase = requireSupabase();

    if (!feedback.trim()) {
      throw new Error('Please provide feedback explaining the corrections required.');
    }

    const { error } = await supabase.rpc(
      'return_assignment_submission',
      {
        p_submission_id: submissionId,
        p_feedback: feedback.trim(),
      }
    );

    if (error) throw error;
  },
};
