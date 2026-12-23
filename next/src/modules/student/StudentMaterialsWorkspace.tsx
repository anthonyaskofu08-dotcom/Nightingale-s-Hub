
import { useEffect, useState, type ReactNode } from 'react';
import {
  listStudentMaterials,
  uploadStudentMaterial,
  deleteStudentMaterial,
  listStudentLearningResponses,
  generateStudentLearningResponse,
  retryStudentMaterialProcessing,
  deleteStudentLearningResponse,
  type StudentMaterial,
  type StudentLearningResponse,
} from '../../services/supabase/studentMaterials';
import {
  Button,
  Card,
  EmptyState,
  Eyebrow,
} from '../../components/ui/Primitives';
import '../../styles/module-workspace.css';

function formatFileSize(bytes: number): string {
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }

  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(undefined, {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

function formatLabel(value: string): string {
  return value
    .replace(/_/g, ' ')
    .replace(/\b\w/g, (letter) => letter.toUpperCase());
}

function ContentValue({
  value,
}: {
  value: unknown;
}): ReactNode {
  if (value === null || value === undefined) {
    return null;
  }

  if (typeof value === 'string' || typeof value === 'number') {
    return <p>{String(value)}</p>;
  }

  if (typeof value === 'boolean') {
    return <p>{value ? 'Yes' : 'No'}</p>;
  }

  if (Array.isArray(value)) {
    return (
      <ul className="workspace-stack">
        {value.map((item, index) => (
          <li key={index}>
            <ContentValue value={item} />
          </li>
        ))}
      </ul>
    );
  }

  if (typeof value === 'object') {
    const entries = Object.entries(
      value as Record<string, unknown>,
    );

    return (
      <div className="workspace-stack">
        {entries.map(([key, item]) => (
          <section key={key}>
            <h4>{formatLabel(key)}</h4>
            <ContentValue value={item} />
          </section>
        ))}
      </div>
    );
  }

  return null;
}

export default function StudentMaterialsWorkspace() {
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  const [responses, setResponses] = useState<StudentLearningResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [generating, setGenerating] = useState<string | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [retrying, setRetrying] = useState<string | null>(null);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('Nursing notes');

  const [activeResponse, setActiveResponse] =
    useState<StudentLearningResponse | null>(null);
  const [clockNow,setClockNow]=useState(Date.now());

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function loadWorkspace() {
    setLoading(true);
    setError('');

    try {
      const [materialData, responseData] = await Promise.all([
        listStudentMaterials(),
        listStudentLearningResponses(),
      ]);

      setMaterials(materialData);
      setResponses(responseData);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to load your learning library.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadWorkspace();
  }, []);

  useEffect(()=>{const timer=window.setInterval(()=>setClockNow(Date.now()),60_000);return()=>window.clearInterval(timer);},[]);

  async function handleUpload() {
    if (!selectedFile) {
      setError('Please choose a learning material first.');
      return;
    }

    setUploading(true);
    setUploadProgress(0);
    setError('');
    setMessage('');

    try {
      await uploadStudentMaterial(
        selectedFile,
        title.trim() || selectedFile.name,
        category,
        setUploadProgress,
      );

      setSelectedFile(null);
      setTitle('');
      setMessage('Your learning material has been uploaded.');

      const fileInput = document.getElementById(
        'student-material-file',
      ) as HTMLInputElement | null;

      if (fileInput) fileInput.value = '';

      await loadWorkspace();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'The upload failed.',
      );
    } finally {
      setUploading(false);
    }
  }

  async function handleGenerate(
    material: StudentMaterial,
    responseType: 'simplified_notes' | 'questions',
  ) {
    const operationKey = `${material.id}:${responseType}`;

    setGenerating(operationKey);
    setError('');
    setMessage('');

    try {
      await generateStudentLearningResponse(
        material.id,
        responseType,
      );

      setMessage(
        responseType === 'simplified_notes'
          ? 'Your simplified notes have been generated.'
          : 'Your practice questions have been generated.',
      );

      await loadWorkspace();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to generate your learning response.',
      );
    } finally {
      setGenerating(null);
    }
  }

  async function handleRetryProcessing(material:StudentMaterial){
    setRetrying(material.id);setError('');setMessage('');
    try{const status=await retryStudentMaterialProcessing(material.id);await loadWorkspace();if(status==='completed')setMessage('Document processing completed.');else setError('The retry ran but processing failed again. Review the file and try later.');}
    catch(err){await loadWorkspace();setError(err instanceof Error?err.message:'Document processing could not be retried.');}
    finally{setRetrying(null);}
  }

  async function handleDeleteMaterial(material: StudentMaterial) {
    const confirmed = window.confirm(
      `Delete "${material.title}"? Its saved learning responses will also be deleted.`,
    );

    if (!confirmed) return;

    setDeleting(material.id);
    setError('');
    setMessage('');

    try {
      await deleteStudentMaterial(material);

      setMaterials((current) =>
        current.filter((item) => item.id !== material.id),
      );

      setResponses((current) =>
        current.filter((item) => item.materialId !== material.id),
      );

      if (activeResponse?.materialId === material.id) {
        setActiveResponse(null);
      }

      setMessage('The material has been deleted.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to delete this material.',
      );
      await loadWorkspace();
    } finally {
      setDeleting(null);
    }
  }

  async function handleDeleteResponse(response: StudentLearningResponse) {
    const confirmed = window.confirm(
      'Delete this saved learning response?',
    );

    if (!confirmed) return;

    try {
      await deleteStudentLearningResponse(response.id);

      setResponses((current) =>
        current.filter((item) => item.id !== response.id),
      );

      if (activeResponse?.id === response.id) {
        setActiveResponse(null);
      }

      setMessage('Learning response deleted.');
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to delete this response.',
      );
    }
  }

  return (
    <div className="module-workspace">
      <header className="module-workspace__header">
        <Eyebrow>PERSONAL LEARNING LIBRARY</Eyebrow>
        <h1>My Study Materials</h1>
        <p>
          Keep your learning resources organised. Turn your own
          uploaded materials into simplified notes or practice
          questions, and return to your saved learning responses
          whenever you need them.
        </p>
      </header>

      {error && (
        <div className="identity-error" role="alert">
          {error}
        </div>
      )}

      {message && (
        <div className="identity-success" role="status">
          {message}
        </div>
      )}

      <Card>
        <Eyebrow>ADD LEARNING RESOURCES</Eyebrow>
        <h2>Upload study material</h2>
        <p className="muted">
          Upload PDF, DOCX, PPTX or TXT documents. Maximum file
          size is 50 MB.
        </p>

        <div className="workspace-stack">
          <label className="field-label">
            Material title
            <input
              type="text"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Give your material a title"
            />
          </label>

          <label className="field-label">
            Category
            <select
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option>Nursing notes</option>
              <option>Lecture materials</option>
              <option>Books and chapters</option>
              <option>Clinical guidelines</option>
              <option>Revision materials</option>
              <option>Research materials</option>
              <option>Other</option>
            </select>
          </label>

          <label className="field-label">
            Select document
            <input
              id="student-material-file"
              type="file"
              accept=".pdf,.docx,.pptx,.txt"
              onChange={(event) =>
                setSelectedFile(event.target.files?.[0] ?? null)
              }
            />
          </label>

          {selectedFile && (
            <p className="muted small-text">
              Selected: {selectedFile.name} (
              {formatFileSize(selectedFile.size)})
            </p>
          )}

          <div className="button-row">
            <Button
              variant="primary"
              disabled={uploading || !selectedFile}
              onClick={handleUpload}
            >
              {uploading ? (selectedFile && selectedFile.size > 6 * 1024 * 1024 ? `Uploading ${uploadProgress}%…` : 'Uploading...') : 'Upload material'}
            </Button>
          </div>
        </div>
      </Card>

      <section className="workspace-stack">
        <div className="workspace-section-head">
          <Eyebrow>YOUR PRIVATE COLLECTION</Eyebrow>
          <h2>Uploaded materials</h2>
          <p className="muted">
            These documents belong to your account and are not
            visible to other students.
          </p>
        </div>

        {loading ? (
          <Card>
            <p className="muted">Loading your materials...</p>
          </Card>
        ) : materials.length === 0 ? (
          <EmptyState title="Your learning library is ready">
            Upload your first study material to begin building
            your personal learning collection.
          </EmptyState>
        ) : (
          <div className="workspace-stack">
            {materials.map((material) => {
              const notesKey = `${material.id}:simplified_notes`;
              const questionsKey = `${material.id}:questions`;
              const isGenerating =
                generating === notesKey ||
                generating === questionsKey;

              return (
                <Card key={material.id}>
                  <div className="workspace-stack">
                    <div>
                      <h3>{material.title}</h3>
                      <p className="muted">{material.fileName}</p>
                      <p className="muted small-text">
                        {material.category} ·{' '}
                        {formatFileSize(material.fileSize)}
                      </p>
                      <p className="muted small-text">
                        Added {formatDate(material.addedAt)} ·{' '}
                        {formatLabel(material.processingStatus)}
                      </p>
                    </div>

                    <div className="button-row">
                      <Button
                        variant="primary"
                        disabled={isGenerating || deleting === material.id}
                        onClick={() =>
                          handleGenerate(material, 'simplified_notes')
                        }
                      >
                        {generating === notesKey
                          ? 'Creating notes...'
                          : 'Create simplified notes'}
                      </Button>

                      <Button
                        variant="secondary"
                        disabled={isGenerating || deleting === material.id}
                        onClick={() =>
                          handleGenerate(material, 'questions')
                        }
                      >
                        {generating === questionsKey
                          ? 'Creating questions...'
                          : 'Generate questions'}
                      </Button>

                      {(material.processingStatus==='failed'||(material.processingStatus==='processing'&&clockNow-new Date(material.updatedAt).getTime()>10*60_000))&&<Button variant="secondary" disabled={Boolean(retrying)||isGenerating||deleting===material.id} onClick={()=>void handleRetryProcessing(material)}>{retrying===material.id?'Retrying processing…':material.processingStatus==='failed'?'Retry document processing':'Resume stalled processing'}</Button>}

                      <Button
                        variant="quiet"
                        disabled={isGenerating || deleting === material.id}
                        onClick={() => handleDeleteMaterial(material)}
                      >
                        {deleting === material.id
                          ? 'Deleting...'
                          : 'Delete material'}
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </section>

      <section className="workspace-stack">
        <div className="workspace-section-head">
          <Eyebrow>YOUR GENERATED LEARNING</Eyebrow>
          <h2>Saved learning responses</h2>
          <p className="muted">
            Revisit notes and questions generated from your
            uploaded learning materials.
          </p>
        </div>

        {loading ? (
          <Card>
            <p className="muted">Loading your saved responses...</p>
          </Card>
        ) : responses.length === 0 ? (
          <EmptyState title="No saved responses yet">
            Choose simplified notes or generated questions from
            one of your uploaded materials. Your completed
            responses will appear here.
          </EmptyState>
        ) : (
          <div className="workspace-stack">
            {responses.map((response) => (
              <Card key={response.id}>
                <div className="workspace-stack">
                  <div>
                    <h3>{response.title}</h3>
                    <p className="muted small-text">
                      {response.responseType === 'simplified_notes'
                        ? 'Simplified notes'
                        : 'Practice questions'}
                      {' · '}
                      {formatDate(response.createdAt)}
                    </p>
                    <p className="muted small-text">Status: {formatLabel(response.status)}</p>
                  </div>

                  <div className="button-row">
                    <Button
                      variant="primary"
                      disabled={response.status !== 'completed'}
                      onClick={() => setActiveResponse(response)}
                    >
                      Open response
                    </Button>

                    <Button
                      variant="quiet"
                      onClick={() => handleDeleteResponse(response)}
                    >
                      Delete response
                    </Button>
                  </div>
                </div>
              </Card>
            ))}
          </div>
        )}
      </section>

      {activeResponse && (
        <Card>
          <div className="workspace-stack">
            <div>
              <Eyebrow>PRIVATE LEARNING RESPONSE</Eyebrow>
              <h2>{activeResponse.title}</h2>
              <p className="muted">
                {activeResponse.responseType === 'simplified_notes'
                  ? 'Simplified learning notes'
                  : 'Practice questions and explanations'}
              </p>
            </div>

            <ContentValue value={activeResponse.content} />

            <div className="button-row">
              <Button
                variant="secondary"
                onClick={() => setActiveResponse(null)}
              >
                Close response
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
}
