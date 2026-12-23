import { useEffect, useState } from 'react';
import { Button, Card, Eyebrow } from '../../components/ui/Primitives';
import {
  deleteInstitutionTeachingMaterial,
  getInstitutionTeachingMaterialUrl,
  listInstitutionTeachingMaterials,
  listMyTeachingMaterialInstitutions,
  hasActiveIndependentLecturerSubscription,
  uploadInstitutionTeachingMaterial,
  type InstitutionTeachingMaterial,
  type TeachingMaterialInstitution,
} from '../../services/supabase/institutionTeachingMaterials';

function formatSize(bytes: number): string {
  return bytes < 1024 * 1024
    ? `${(bytes / 1024).toFixed(1)} KB`
    : `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function LecturerTeachingMaterials() {
  const [institutions, setInstitutions] = useState<TeachingMaterialInstitution[]>([]);
  const [materials, setMaterials] = useState<InstitutionTeachingMaterial[]>([]);
  const [institutionId, setInstitutionId] = useState('');
  const [independentAccess, setIndependentAccess] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState('Lecture notes');
  const [programme, setProgramme] = useState('');
  const [unit, setUnit] = useState('');
  const [topic, setTopic] = useState('');
  const [publicationStatus, setPublicationStatus] = useState<'draft' | 'published'>('published');
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  const [openingId, setOpeningId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  async function refresh() {
    const [institutionRows, materialRows, independentAllowed] = await Promise.all([
      listMyTeachingMaterialInstitutions(),
      listInstitutionTeachingMaterials(),
      hasActiveIndependentLecturerSubscription(),
    ]);
    setInstitutions(institutionRows);
    setMaterials(materialRows);
    setIndependentAccess(independentAllowed);
    setInstitutionId((current) => current || institutionRows[0]?.id || '');
  }

  useEffect(() => {
    let active = true;
    void refresh()
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Teaching materials could not be loaded.');
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  async function handleUpload() {
    if (!file) {
      setError('Choose a document or image first.');
      return;
    }
    setUploading(true);
    setError('');
    setMessage('');
    try {
      await uploadInstitutionTeachingMaterial({
        file,
        institutionId: institutionId || undefined,
        title: title.trim() || file.name,
        description,
        category,
        programme,
        unit,
        topic,
        publicationStatus,
      });
      setFile(null);
      setTitle('');
      setDescription('');
      setProgramme('');
      setUnit('');
      setTopic('');
      const picker = document.getElementById('lecturer-teaching-material-file') as HTMLInputElement | null;
      if (picker) picker.value = '';
      await refresh();
      setMessage(publicationStatus === 'published'
        ? 'Teaching material uploaded and published to eligible students.'
        : 'Teaching material uploaded and saved as a draft.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Teaching material upload failed.');
    } finally {
      setUploading(false);
    }
  }

  async function handleOpen(material: InstitutionTeachingMaterial) {
    setOpeningId(material.id);
    setError('');
    try {
      const url = await getInstitutionTeachingMaterialUrl(material);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The teaching material could not be opened.');
    } finally {
      setOpeningId(null);
    }
  }

  async function handleDelete(material: InstitutionTeachingMaterial) {
    if (!window.confirm(`Delete "${material.title}" and its stored file?`)) return;
    setDeletingId(material.id);
    setError('');
    setMessage('');
    try {
      await deleteInstitutionTeachingMaterial(material);
      setMaterials((current) => current.filter((item) => item.id !== material.id));
      setMessage('Teaching material deleted.');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The teaching material could not be deleted.');
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="module-workspace">
      <header className="module-workspace__header">
        <Eyebrow>LECTURER TEACHING RESOURCES</Eyebrow>
        <h1>Teaching Materials</h1>
      </header>

      {error && <div className="identity-error" role="alert">{error}</div>}
      {message && <div className="identity-success" role="status">{message}</div>}

      <Card>
        <Eyebrow>UPLOAD MATERIAL</Eyebrow>
        <h2>Add teaching resource</h2>
        {!institutions.length && !independentAccess ? (
          <p className="muted">An active institution lecturer assignment or an active independent lecturer subscription is required to upload teaching materials.</p>
        ) : (
          <div className="workspace-stack">
            {independentAccess && institutions.length > 0 && (
              <label className="field-label">Publishing destination
                <select value={institutionId || 'independent'} onChange={(event) => setInstitutionId(event.target.value === 'independent' ? '' : event.target.value)}>
                  <option value="independent">My independent lecturer Library</option>
                  {institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            {!independentAccess && institutions.length > 1 && (
              <label className="field-label">Institution
                <select value={institutionId} onChange={(event) => setInstitutionId(event.target.value)}>
                  {institutions.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </select>
              </label>
            )}
            <label className="field-label">Resource title
              <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} placeholder="Enter a clear resource title" />
            </label>
            <label className="field-label">Description
              <textarea value={description} onChange={(event) => setDescription(event.target.value)} maxLength={2000} rows={3} placeholder="What will students learn from this resource?" />
            </label>
            <label className="field-label">Category
              <select value={category} onChange={(event) => setCategory(event.target.value)}>
                <option>Lecture notes</option>
                <option>Presentation</option>
                <option>Reading material</option>
                <option>Clinical guideline</option>
                <option>Practical checklist</option>
                <option>Revision material</option>
                <option>Other</option>
              </select>
            </label>
            <label className="field-label">Programme
              <input value={programme} onChange={(event) => setProgramme(event.target.value)} placeholder="e.g. Diploma in Nursing or BScN" />
            </label>
            <label className="field-label">Unit
              <input value={unit} onChange={(event) => setUnit(event.target.value)} placeholder="Unit name or code" />
            </label>
            <label className="field-label">Topic
              <input value={topic} onChange={(event) => setTopic(event.target.value)} placeholder="Optional topic" />
            </label>
            <label className="field-label">File
              <input
                id="lecturer-teaching-material-file"
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.txt,application/pdf,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation,text/plain"
                onChange={(event) => setFile(event.target.files?.[0] ?? null)}
              />
            </label>
            {file && <p className="muted small-text">Selected: {file.name} · {formatSize(file.size)}</p>}
            <label className="field-label">Availability
              <select value={publicationStatus} onChange={(event) => setPublicationStatus(event.target.value as 'draft' | 'published')}>
                <option value="published">Publish for eligible students</option>
                <option value="draft">Save as draft</option>
              </select>
            </label>
            <p className="muted small-text">Private lecturer storage · Maximum 25 MB per file. Supported: PDF, DOC, DOCX, PPT, PPTX and TXT. Independent publishing requires an active lecturer subscription.</p>
            <div className="button-row">
              <Button variant="primary" disabled={uploading || !file || (!institutionId && !independentAccess)} onClick={handleUpload}>
                {uploading ? 'Uploading…' : 'Upload teaching material'}
              </Button>
            </div>
          </div>
        )}
      </Card>

      <section className="workspace-stack">
        <div className="workspace-section-head">
          <Eyebrow>YOUR INSTITUTION RESOURCES</Eyebrow>
          <h2>Uploaded materials</h2>
        </div>
        {loading ? <Card><p className="muted">Loading teaching materials…</p></Card>
          : materials.length === 0 ? <Card><p className="muted">No teaching materials have been uploaded to your authorised Library yet.</p></Card>
          : materials.map((material) => (
            <Card key={material.id}>
              <div className="section-heading">
                <div>
                  <h3>{material.title}</h3>
                  <p className="muted">{material.file_name} · {formatSize(Number(material.file_size))}</p>
                  <p className="muted">{material.category}{material.programme ? ` · ${material.programme}` : ''}{material.unit ? ` · ${material.unit}` : ''}{material.topic ? ` · ${material.topic}` : ''}</p>
                  <span className="status-chip">{material.publication_status}</span>
                </div>
              </div>
              {material.description && <p>{material.description}</p>}
              <div className="button-row">
                <Button variant="secondary" disabled={openingId === material.id} onClick={() => void handleOpen(material)}>
                  {openingId === material.id ? 'Opening…' : 'Open file'}
                </Button>
                <Button variant="secondary" disabled={deletingId === material.id} onClick={() => void handleDelete(material)}>
                  {deletingId === material.id ? 'Deleting…' : 'Delete'}
                </Button>
              </div>
            </Card>
          ))}
      </section>
    </div>
  );
}
