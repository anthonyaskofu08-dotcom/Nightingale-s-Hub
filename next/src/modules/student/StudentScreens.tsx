
import { useEffect, useMemo, useState } from 'react';
import type { FormEvent, ChangeEvent } from 'react';
import type { ProgrammeId, ScreenId } from '../../data/models';
import {
  programmes,
  resources,
  subjectsByProgramme,
} from '../../data/demo/catalogue';
import {
  Card,
  EmptyState,
  Eyebrow,
} from '../../components/ui/Primitives';
import {
  listStudentMaterials,
  uploadStudentMaterial,
  deleteStudentMaterial,
  type StudentMaterial,
} from '../../services/supabase/studentMaterials';

type Props = {
  screen: ScreenId;
  programme: ProgrammeId;
  pathway: 'independent' | 'institutional';
  bookmarks: string[];
  selected: string;
  setProgramme: (id: ProgrammeId) => void;
  setScreen: (id: ScreenId) => void;
  openResource: (id: string) => void;
  toggleBookmark: (id: string) => void;
  notify: (message: string) => void;
  fileName: string;
  setFileName: (name: string) => void;
};

export default function StudentScreens(p: Props) {
  const [search, setSearch] = useState('');
  const [selectedSubject, setSelectedSubject] = useState('All');
  const [selectedLevel, setSelectedLevel] = useState('All');

  const [materialTitle, setMaterialTitle] = useState('');
  const [materialCategory, setMaterialCategory] = useState('Study notes');
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [materials, setMaterials] = useState<StudentMaterial[]>([]);
  const [materialError, setMaterialError] = useState('');
  const [isUploading, setIsUploading] = useState(false);
  const [isLoadingMaterials, setIsLoadingMaterials] = useState(false);
  const [deletingMaterialId, setDeletingMaterialId] = useState<string | null>(null);

  const isIndependent = p.pathway === 'independent';
  const heading = isIndependent
    ? 'Independent learning space'
    : 'Institution learning space';

  const availableProgrammes = programmes;

  const availableResources = useMemo(
    () =>
      resources.filter(
        (resource) =>
          resource.programmeId === p.programme &&
          resource.status === 'Published'
      ),
    [p.programme]
  );

  const subjects = subjectsByProgramme[p.programme] ?? [];

  const filteredResources = useMemo(() => {
    return availableResources.filter((resource) => {
      const matchesSearch = [
        resource.title,
        resource.description,
        resource.subject,
        resource.topic,
        resource.subtopic,
      ]
        .join(' ')
        .toLowerCase()
        .includes(search.toLowerCase());

      const matchesSubject =
        selectedSubject === 'All' ||
        resource.subject === selectedSubject;

      const matchesLevel =
        selectedLevel === 'All' ||
        resource.level === selectedLevel;

      return matchesSearch && matchesSubject && matchesLevel;
    });
  }, [availableResources, search, selectedSubject, selectedLevel]);

  const savedResources = resources.filter(
    (resource) =>
      p.bookmarks.includes(resource.id) &&
      resource.status === 'Published'
  );

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0] ?? null;
    setMaterialError('');

    if (!file) {
      setSelectedFile(null);
      p.setFileName('');
      return;
    }

    const allowedExtensions = /\.(pdf|doc|docx|ppt|pptx|txt)$/i;

    if (!allowedExtensions.test(file.name)) {
      setMaterialError(
        'Choose a PDF, Word, PowerPoint or text document.'
      );
      event.target.value = '';
      setSelectedFile(null);
      p.setFileName('');
      return;
    }

    if (file.size > 25 * 1024 * 1024) {
      setMaterialError('The maximum file size is 25 MB.');
      event.target.value = '';
      setSelectedFile(null);
      p.setFileName('');
      return;
    }

    setSelectedFile(file);
    p.setFileName(file.name);

    if (!materialTitle.trim()) {
      setMaterialTitle(file.name.replace(/\.[^/.]+$/, ''));
    }
  };

  const addMaterial = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setMaterialError('');

    if (!selectedFile) {
      setMaterialError('Select a document first.');
      return;
    }

    if (!materialTitle.trim()) {
      setMaterialError('Enter a title for this material.');
      return;
    }

    if (isUploading) return;

    const file = selectedFile;
    const title = materialTitle.trim();
    const category = materialCategory;
    const form = event.currentTarget;

    setIsUploading(true);

    try {
      const savedMaterial = await uploadStudentMaterial(
        file,
        title,
        category
      );

      setMaterials((current) => [
        savedMaterial,
        ...current.filter((item) => item.id !== savedMaterial.id),
      ]);

      setMaterialTitle('');
      setMaterialCategory('Study notes');
      setSelectedFile(null);
      p.setFileName('');
      form.reset();

      p.notify(
        'Your document has been securely saved to your study library and added to the knowledge processing queue.'
      );
    } catch (error) {
      console.error('Student material upload failed:', error);

      setMaterialError(
        error instanceof Error
          ? error.message
          : 'The document could not be uploaded. Please try again.'
      );
    } finally {
      setIsUploading(false);
    }
  };

  const removeMaterial = async (material: StudentMaterial) => {
    if (deletingMaterialId) return;

    const confirmed = window.confirm(
      `Are you sure you want to permanently delete "${material.title}"?`
    );

    if (!confirmed) return;

    setDeletingMaterialId(material.id);
    setMaterialError('');

    try {
      await deleteStudentMaterial(material);

      setMaterials((current) =>
        current.filter((item) => item.id !== material.id)
      );

      p.notify('Study material permanently deleted.');
    } catch (error) {
      console.error('Student material deletion failed:', error);

      setMaterialError(
        error instanceof Error
          ? error.message
          : 'The material could not be deleted. Please try again.'
      );
    } finally {
      setDeletingMaterialId(null);
    }
  };

  useEffect(() => {
    if (p.screen !== 'materials') return;

    let active = true;

    const loadMaterials = async () => {
      setIsLoadingMaterials(true);
      setMaterialError('');

      try {
        const savedMaterials = await listStudentMaterials();

        if (active) {
          setMaterials(savedMaterials);
        }
      } catch (error) {
        console.error('Could not load student materials:', error);

        if (active) {
          setMaterialError(
            error instanceof Error
              ? error.message
              : 'Your study materials could not be loaded.'
          );
        }
      } finally {
        if (active) {
          setIsLoadingMaterials(false);
        }
      }
    };

    void loadMaterials();

    return () => {
      active = false;
    };
  }, [p.screen]);

  if (p.screen === 'overview') {
    return (
      <>
        <Eyebrow>STUDENT LEARNING SPACE</Eyebrow>
        <h1>Welcome to your learning space.</h1>
        <p className="muted">
          {heading}. Access your academic resources, study materials and
          learning activities from one place.
        </p>

        <div className="grid two">
          <Card>
            <Eyebrow>ACADEMIC LEARNING</Eyebrow>
            <h2>Nursing Catalogue</h2>
            <p className="muted">
              Browse the academic programmes and learning resources made
              available to your account.
            </p>
            <button
              className="button button-primary"
              onClick={() => p.setScreen('catalogue')}
            >
              Open Nursing Catalogue
            </button>
          </Card>

          <Card>
            <Eyebrow>PERSONAL LIBRARY</Eyebrow>
            <h2>Saved Resources</h2>
            <p className="muted">
              Access learning resources you have saved to your account.
            </p>
            <button
              className="button"
              onClick={() => p.setScreen('saved')}
            >
              Open Saved Resources
            </button>
          </Card>

          <Card>
            <Eyebrow>STUDY MATERIALS</Eyebrow>
            <h2>My Study Materials</h2>
            <p className="muted">
              Organise your personal documents, notes and learning materials.
            </p>
            <button
              className="button"
              onClick={() => p.setScreen('materials')}
            >
              Open My Study Materials
            </button>
          </Card>

          <Card>
            <Eyebrow>ACADEMIC WORK</Eyebrow>
            <h2>Academic Workspace</h2>
            <p className="muted">
              Manage your personal academic notes and study work.
            </p>
            <button
              className="button"
              onClick={() => p.setScreen('workspace')}
            >
              Open Academic Workspace
            </button>
          </Card>
        </div>
      </>
    );
  }

  if (p.screen === 'catalogue') {
    return (
      <>
        <Eyebrow>ACADEMIC LEARNING</Eyebrow>
        <h1>Nursing Catalogue</h1>
        <p className="muted">
          Explore programmes, academic levels, subjects, units and
          published learning resources available to your learning pathway.
        </p>

        <Card>
          <Eyebrow>YOUR LEARNING PATHWAY</Eyebrow>
          <h2>Select an academic programme</h2>

          {availableProgrammes.length > 0 ? (
            <div className="field">
              <label className="field-label" htmlFor="catalogue-programme">
                Programme
              </label>
              <select
                id="catalogue-programme"
                className="field-input"
                value={p.programme}
                onChange={(event) => {
                  p.setProgramme(event.target.value as ProgrammeId);
                  setSelectedSubject('All');
                  setSelectedLevel('All');
                }}
              >
                {availableProgrammes.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.name}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <EmptyState title="No programme available">
              Programmes will appear here when they have been configured
              and published for your learning pathway.
            </EmptyState>
          )}
        </Card>

        {availableProgrammes.length > 0 && (
          <>
            <Card>
              <Eyebrow>CATALOGUE FILTERS</Eyebrow>
              <h2>Find learning content</h2>

              <label className="field-label" htmlFor="catalogue-search">
                Search catalogue
              </label>
              <input
                id="catalogue-search"
                className="field-input"
                type="search"
                placeholder="Search titles, subjects, topics or units..."
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />

              <label className="field-label" htmlFor="catalogue-subject">
                Subject
              </label>
              <select
                id="catalogue-subject"
                className="field-input"
                value={selectedSubject}
                onChange={(event) =>
                  setSelectedSubject(event.target.value)
                }
              >
                <option value="All">All subjects</option>
                {subjects.map((subject) => (
                  <option key={subject} value={subject}>
                    {subject}
                  </option>
                ))}
              </select>

              <label className="field-label" htmlFor="catalogue-level">
                Academic level
              </label>
              <select
                id="catalogue-level"
                className="field-input"
                value={selectedLevel}
                onChange={(event) =>
                  setSelectedLevel(event.target.value)
                }
              >
                <option value="All">All levels</option>
                {[...new Set(availableResources.map((item) => item.level))].map(
                  (level) => (
                    <option key={level} value={level}>
                      {level}
                    </option>
                  )
                )}
              </select>
            </Card>

            <div className="section-heading">
              <div>
                <Eyebrow>PUBLISHED LEARNING MATERIALS</Eyebrow>
                <h2>Available resources</h2>
              </div>
              <span>{filteredResources.length} resources</span>
            </div>

            {filteredResources.length > 0 ? (
              <div className="grid two">
                {filteredResources.map((resource) => (
                  <Card key={resource.id}>
                    <Eyebrow>{resource.kind}</Eyebrow>
                    <h3>{resource.title}</h3>
                    <p className="muted">{resource.description}</p>
                    <p className="muted">
                      {resource.subject} · {resource.topic}
                    </p>
                    <div className="button-row">
                      <button
                        className="button button-primary"
                        onClick={() => p.openResource(resource.id)}
                      >
                        Open resource
                      </button>
                      <button
                        className="button"
                        onClick={() => p.toggleBookmark(resource.id)}
                      >
                        {p.bookmarks.includes(resource.id)
                          ? 'Remove saved'
                          : 'Save resource'}
                      </button>
                    </div>
                  </Card>
                ))}
              </div>
            ) : (
              <EmptyState title="No published resources found">
                There are currently no matching published resources for
                this programme and your selected filters.
              </EmptyState>
            )}
          </>
        )}
      </>
    );
  }

  if (p.screen === 'learning') {
    return (
      <>
        <button
          className="text-button"
          onClick={() => p.setScreen('catalogue')}
        >
          ← Back to Nursing Catalogue
        </button>
        <Eyebrow>LEARNING RESOURCE</Eyebrow>
        <h1>Learning Resource</h1>
        <EmptyState title="Resource not available">
          This resource could not be loaded. Return to the Nursing Catalogue
          and select an available resource.
        </EmptyState>
      </>
    );
  }

  if (p.screen === 'saved') {
    return (
      <>
        <Eyebrow>PERSONAL LIBRARY</Eyebrow>
        <h1>Saved Resources</h1>
        <p className="muted">
          Resources you have bookmarked for later study.
        </p>

        {savedResources.length > 0 ? (
          <div className="grid two">
            {savedResources.map((resource) => (
              <Card key={resource.id}>
                <Eyebrow>{resource.kind}</Eyebrow>
                <h2>{resource.title}</h2>
                <p className="muted">{resource.description}</p>
                <p className="muted">
                  {resource.subject} · {resource.topic}
                </p>
                <div className="button-row">
                  <button
                    className="button button-primary"
                    onClick={() => p.openResource(resource.id)}
                  >
                    Open resource
                  </button>
                  <button
                    className="button"
                    onClick={() => p.toggleBookmark(resource.id)}
                  >
                    Remove saved
                  </button>
                </div>
              </Card>
            ))}
          </div>
        ) : (
          <Card>
            <EmptyState title="No saved resources yet">
              Open the Nursing Catalogue and select Save Resource on
              materials you want to revisit.
            </EmptyState>
          </Card>
        )}
      </>
    );
  }

  if (p.screen === 'materials') {
    return (
      <>
        <Eyebrow>PERSONAL STUDY LIBRARY</Eyebrow>
        <h1>My Study Materials</h1>
        <p className="muted">
          Upload your study documents into one organised library.
          Nightingale’s Hub automatically saves your documents and adds
          them to the knowledge-processing queue.
        </p>

        <Card>
          <Eyebrow>ADD A DOCUMENT</Eyebrow>
          <h2>Add to your study library</h2>

          <form onSubmit={addMaterial}>
            <label className="field-label" htmlFor="material-title">
              Material title
            </label>
            <input
              id="material-title"
              className="field-input"
              value={materialTitle}
              onChange={(event) =>
                setMaterialTitle(event.target.value)
              }
              placeholder="e.g. Fundamentals of Nursing notes"
              required
            />

            <label className="field-label" htmlFor="material-category">
              Material category
            </label>
            <select
              id="material-category"
              className="field-input"
              value={materialCategory}
              onChange={(event) =>
                setMaterialCategory(event.target.value)
              }
            >
              <option>Study notes</option>
              <option>Lecture notes</option>
              <option>Revision materials</option>
              <option>Past examination papers</option>
              <option>Research paper</option>
              <option>Clinical learning material</option>
              <option>Other learning document</option>
            </select>

            <label className="field-label" htmlFor="material-file">
              Select document
            </label>
            <input
              id="material-file"
              className="field-input"
              type="file"
              accept=".pdf,.doc,.docx,.ppt,.pptx,.txt"
              onChange={handleFileChange}
            />

            <p className="identity-small">
              Accepted formats: PDF, DOC, DOCX, PPT, PPTX and TXT.
              Maximum file size: 25 MB.
            </p>

            {p.fileName && (
              <div className="callout">
                Selected file: <strong>{p.fileName}</strong>
              </div>
            )}

            <div className="callout">
              <strong>Automatic knowledge organisation</strong>
              <p>
                Uploaded documents are stored in your personal study
                library and automatically entered into the platform's
                knowledge-processing queue.
              </p>
              <p>
                Extracted educational information can support services
                such as the Nursing Catalogue, AI Nursing Tutor and
                Assignment Research once processing is connected.
              </p>
              <p>
                Patient records, identifiable personal information,
                restricted institutional documents and material that
                cannot legally be processed or reused must be protected
                or excluded. The original document is not automatically
                published or redistributed.
              </p>
            </div>

            {materialError && (
              <div className="identity-error" role="alert">
                {materialError}
              </div>
            )}

            <button
              className="button button-primary"
              type="submit"
              disabled={isUploading}
            >
              {isUploading
                ? 'Uploading and saving...'
                : 'Add to My Study Library'}
            </button>
          </form>
        </Card>

        <div className="section-heading">
          <div>
            <Eyebrow>YOUR DOCUMENTS</Eyebrow>
            <h2>My materials</h2>
          </div>
          <span>{materials.length} materials</span>
        </div>

        {isLoadingMaterials ? (
          <Card>
            <p className="muted">
              Loading your saved study materials...
            </p>
          </Card>
        ) : materials.length > 0 ? (
          materials.map((material) => (
            <Card key={material.id}>
              <div className="section-heading">
                <div>
                  <h2>{material.title}</h2>
                  <p className="muted">
                    {material.category} · {material.fileName}
                  </p>
                </div>

                <span className="status-chip">
                  {material.processingStatus === 'pending'
                    ? 'Awaiting processing'
                    : material.processingStatus === 'processing'
                      ? 'Processing'
                      : material.processingStatus === 'completed'
                        ? 'Processed'
                        : material.processingStatus === 'needs_review'
                          ? 'Needs review'
                          : 'Processing failed'}
                </span>
              </div>

              <p className="identity-small">
                Added {new Date(material.addedAt).toLocaleString()}
              </p>

              <p className="identity-small">
                File size:{' '}
                {(material.fileSize / (1024 * 1024)).toFixed(2)} MB
              </p>

              <button
                className="button"
                disabled={deletingMaterialId === material.id}
                onClick={() => void removeMaterial(material)}
              >
                {deletingMaterialId === material.id
                  ? 'Deleting...'
                  : 'Delete material'}
              </button>
            </Card>
          ))
        ) : (
          <Card>
            <EmptyState title="No study materials added">
              Documents you upload to your study library will appear here.
            </EmptyState>
          </Card>
        )}

        {materialError && (
          <div className="identity-error" role="alert">
            {materialError}
          </div>
        )}

        <p className="identity-small">
          Your documents are stored in your private study library.
          Each successfully saved document automatically enters the
          knowledge-processing queue. Its processing status is displayed
          above.
        </p>
      </>
    );
  }

  if (p.screen === 'workspace') {
    return (
      <>
        <Eyebrow>PERSONAL ACADEMIC SPACE</Eyebrow>
        <h1>Academic Workspace</h1>
        <p className="muted">
          Organise your academic notes and personal study work.
        </p>
        <Card>
          <h2>Study notes</h2>
          <EmptyState title="Open your Academic Workspace">
            Your private notes and academic work are managed in the
            Academic Workspace.
          </EmptyState>
          <button
            className="button button-primary"
            onClick={() => p.setScreen('workspace')}
          >
            Open workspace
          </button>
        </Card>
      </>
    );
  }

  if (p.screen === 'activity') {
    return (
      <>
        <Eyebrow>LEARNING RECORDS</Eyebrow>
        <h1>Learning Activity &amp; Progress</h1>
        <p className="muted">
          Review your learning activity and academic progress.
        </p>
        <div className="grid two">
          <Card>
            <h2>Learning activity</h2>
            <EmptyState title="Activity records will appear here">
              Resource views, study sessions and completed learning
              activities will be recorded here when activity tracking
              is connected.
            </EmptyState>
          </Card>
          <Card>
            <h2>Learning progress</h2>
            <EmptyState title="Progress records will appear here">
              Your progress will be calculated from recorded learning
              activities and assessments.
            </EmptyState>
          </Card>
        </div>
      </>
    );
  }

  return (
    <>
      <Eyebrow>STUDENT ACCOUNT</Eyebrow>
      <h1>My Profile</h1>
      <p className="muted">
        Your account information and academic details.
      </p>
      <Card>
        <EmptyState title="Profile information">
          Your authenticated account details and academic enrolment
          are managed through your student account.
        </EmptyState>
      </Card>
    </>
  );
}
