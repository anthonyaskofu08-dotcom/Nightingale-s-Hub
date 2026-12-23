import { requireSupabase } from './client';
import { uploadStorageFile, type UploadProgress } from './resumableUpload';

export type StudentMaterial = {
  id: string;
  title: string;
  fileName: string;
  category: string;
  storagePath: string;
  mimeType: string;
  fileSize: number;
  processingStatus:
    | 'pending'
    | 'processing'
    | 'completed'
    | 'failed'
    | 'needs_review';
  addedAt: string;
  updatedAt: string;
};

export type StudentLearningResponse = {
  id: string;
  materialId: string;
  responseType: 'simplified_notes' | 'questions';
  title: string;
  content: Record<string, unknown>;
  status: 'processing' | 'completed' | 'failed';
  modelName: string | null;
  createdAt: string;
};

type StudentMaterialRow = {
  id: string;
  title: string;
  file_name: string;
  category: string;
  storage_path: string;
  mime_type: string;
  file_size: number;
  processing_status: StudentMaterial['processingStatus'];
  created_at: string;
  updated_at:string;
};

type StudentLearningResponseRow = {
  id: string;
  material_id: string;
  response_type: StudentLearningResponse['responseType'];
  title: string;
  content: Record<string, unknown>;
  status: StudentLearningResponse['status'];
  model_name: string | null;
  created_at: string;
};

const BUCKET = 'student-study-library';
const MAX_FILE_SIZE = 50 * 1024 * 1024;

const ALLOWED_MIME_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
};

function mapMaterial(row: StudentMaterialRow): StudentMaterial {
  return {
    id: row.id,
    title: row.title,
    fileName: row.file_name,
    category: row.category,
    storagePath: row.storage_path,
    mimeType: row.mime_type,
    fileSize: Number(row.file_size),
    processingStatus: row.processing_status,
    addedAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapLearningResponse(
  row: StudentLearningResponseRow
): StudentLearningResponse {
  return {
    id: row.id,
    materialId: row.material_id,
    responseType: row.response_type,
    title: row.title,
    content: row.content ?? {},
    status: row.status,
    modelName: row.model_name,
    createdAt: row.created_at,
  };
}

export async function listStudentMaterials(): Promise<StudentMaterial[]> {
  const supabase = requireSupabase();

  const { data, error } = await supabase
    .from('student_materials')
    .select(
      'id,title,file_name,category,storage_path,mime_type,file_size,processing_status,created_at,updated_at'
    )
    .order('created_at', { ascending: false });

  if (error) throw error;

  return (data ?? []).map((row) =>
    mapMaterial(row as StudentMaterialRow)
  );
}

export async function uploadStudentMaterial(
  file: File,
  title: string,
  category: string,
  onUploadProgress?: UploadProgress,
): Promise<StudentMaterial> {
  const supabase = requireSupabase();

  if (file.size <= 0 || file.size > MAX_FILE_SIZE) {
    throw new Error('Choose a document that is no larger than 50 MB.');
  }

  const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
  const mimeType = ALLOWED_MIME_TYPES[extension];

  if (!mimeType) {
    throw new Error('Supported formats are PDF, DOCX, PPTX and TXT.');
  }

  if (!title.trim()) {
    throw new Error('Enter a title for this study material.');
  }

  const { data: authData, error: authError } =
    await supabase.auth.getUser();

  if (authError) throw authError;

  if (!authData.user) {
    throw new Error('Please sign in before uploading a study material.');
  }

  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, '_');
  const storagePath =
    `${authData.user.id}/${crypto.randomUUID()}-${safeName}`;

  await uploadStorageFile(supabase, BUCKET, storagePath, file, {
    cacheControl: '3600',
    contentType: mimeType,
    onProgress: onUploadProgress,
  });

  const { data, error: insertError } = await supabase
    .from('student_materials')
    .insert({
      owner_id: authData.user.id,
      title: title.trim(),
      category: category.trim() || 'General study material',
      file_name: file.name,
      storage_path: storagePath,
      mime_type: mimeType,
      file_size: file.size,
    })
    .select(
      'id,title,file_name,category,storage_path,mime_type,file_size,processing_status,created_at,updated_at'
    )
    .single();

  if (insertError) {
    await supabase.storage.from(BUCKET).remove([storagePath]);
    throw insertError;
  }

  // Start owner-scoped processing immediately after the queue row exists.
  // A temporary function failure must not undo a successful private upload;
  // the queued item remains available for the trusted worker to retry.
  try {
    const { error: processingError } =
      await supabase.functions.invoke('process-knowledge-material', {
        body: {},
      });

    if (processingError) {
      console.warn(
        'Private material processing could not start immediately:',
        processingError.message,
      );
    }
  } catch (processingError) {
    console.warn(
      'Private material processing invocation failed:',
      processingError,
    );
  }

  return mapMaterial(data as StudentMaterialRow);
}

export async function retryStudentMaterialProcessing(materialId:string):Promise<'completed'|'failed'>{
  const supabase=requireSupabase();
  const {data:auth,error:authError}=await supabase.auth.getUser();
  if(authError)throw authError;
  if(!auth.user)throw new Error('Sign in before retrying material processing.');
  const {data,error}=await supabase.functions.invoke('process-knowledge-material',{body:{material_id:materialId}});
  if(error)throw error;
  if(data?.success!==true||!Array.isArray(data.results))throw new Error(data?.error||'The processing service returned an invalid response.');
  const result=data.results.find((item:Record<string,unknown>)=>item.materialId===materialId);
  if(!result)throw new Error('No retry was started. The job may still be processing or may have reached its retry limit.');
  return result.status==='completed'?'completed':'failed';
}

export async function deleteStudentMaterial(
  material: StudentMaterial
): Promise<void> {
  const supabase = requireSupabase();

  const { error: deleteError } = await supabase
    .from('student_materials')
    .delete()
    .eq('id', material.id);

  if (deleteError) throw deleteError;

  // The database relationship cascades to this material's saved responses.
  const { error: storageError } = await supabase.storage
    .from(BUCKET)
    .remove([material.storagePath]);

  if (storageError) {
    throw new Error(
      'The material record was removed, but its stored file could not be deleted. Please contact support.'
    );
  }
}

export async function listStudentLearningResponses(
  materialId?: string
): Promise<StudentLearningResponse[]> {
  const supabase = requireSupabase();

  let query = supabase
    .from('student_learning_responses')
    .select(
      'id,material_id,response_type,title,content,status,model_name,created_at'
    )
    .order('created_at', { ascending: false });

  if (materialId) {
    query = query.eq('material_id', materialId);
  }

  const { data, error } = await query;

  if (error) throw error;

  return (data ?? []).map((row) =>
    mapLearningResponse(row as StudentLearningResponseRow)
  );
}

export async function generateStudentLearningResponse(
  materialId: string,
  responseType: StudentLearningResponse['responseType']
): Promise<void> {
  const supabase = requireSupabase();

  const { data, error } = await supabase.functions.invoke(
    'generate-student-learning-response',
    {
      body: {
        material_id: materialId,
        response_type: responseType,
      },
    }
  );

  if (error) throw error;

  if (data?.success === false) {
    throw new Error(data.error || 'The learning response could not be generated.');
  }
}

export async function deleteStudentLearningResponse(
  responseId: string
): Promise<void> {
  const supabase = requireSupabase();

  const { error } = await supabase
    .from('student_learning_responses')
    .delete()
    .eq('id', responseId);

  if (error) throw error;
}
