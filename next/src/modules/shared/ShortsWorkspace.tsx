
import {
  useEffect,
  useMemo,
  useState,
  type FormEvent,
} from 'react';

import {
  deleteNightingaleShort,
  getNightingaleShortUrl,
  getNightingaleShortsUserId,
  listNightingaleShorts,
  listSavedNightingaleShortIds,
  retryNightingaleShortModeration,
  toggleSavedNightingaleShort,
  updateNightingaleShort,
  uploadNightingaleShort,
  type NightingaleShort,
  type ShortsRole,
  type ShortsModerationStatus,
} from '../../services/supabase/nightingaleShorts';

import {
  Button,
  Card,
  EmptyState,
  Eyebrow,
} from '../../components/ui/Primitives';

type Props = {
  role: ShortsRole;
};

type VideoItem = NightingaleShort & {
  playbackUrl?: string;
};

type EditForm = {
  title: string;
  description: string;
  category: string;
  programme: string;
  unit: string;
  topic: string;
};

type Tab = 'feed' | 'mine' | 'saved' | 'all';

const CATEGORIES = [
  'Fundamentals of Nursing',
  'Medical-Surgical Nursing',
  'Pharmacology',
  'Anatomy and Physiology',
  'Clinical Skills',
  'Midwifery',
  'Community Health Nursing',
  'Mental Health Nursing',
  'Paediatric Nursing',
  'Maternal and Newborn Health',
  'Other Healthcare',
];

const MODERATION_STATUSES: ShortsModerationStatus[] = [
  'pending',
  'processing',
  'approved',
  'flagged',
  'rejected',
  'failed',
];

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60);
  const remainder = seconds % 60;

  return `${minutes}:${String(remainder).padStart(2, '0')}`;
}

function formatSize(bytes: number) {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function formatStatus(value: string) {
  return value.replaceAll('_', ' ');
}

function Status({ value }: { value: string }) {
  const tone =
    value === 'approved'
      ? '#087f65'
      : value === 'flagged' || value === 'failed' || value === 'rejected'
        ? '#b45309'
        : '#64748b';

  return (
    <span
      style={{
        display: 'inline-flex',
        padding: '4px 9px',
        borderRadius: 30,
        color: tone,
        background: `${tone}15`,
        fontSize: 11,
        fontWeight: 750,
        textTransform: 'capitalize',
      }}
    >
      {formatStatus(value)}
    </span>
  );
}

function uniqueValues(items: VideoItem[], field: 'programme' | 'unit' | 'topic') {
  return Array.from(
    new Set(
      items
        .map((item) => item[field]?.trim())
        .filter((value): value is string => Boolean(value)),
    ),
  ).sort((a, b) => a.localeCompare(b));
}

export default function ShortsWorkspace({ role }: Props) {
  const isAdmin = role === 'global_admin';

  const [items, setItems] = useState<VideoItem[]>([]);
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [currentUserId, setCurrentUserId] = useState('');

  const [tab, setTab] = useState<Tab>(isAdmin ? 'all' : 'feed');

  const [category, setCategory] = useState('All subjects');
  const [programmeFilter, setProgrammeFilter] = useState('All programmes');
  const [unitFilter, setUnitFilter] = useState('All units');
  const [topicFilter, setTopicFilter] = useState('All topics');
  const [statusFilter, setStatusFilter] = useState('All statuses');
  const [search, setSearch] = useState('');
  const [showSearch, setShowSearch] = useState(false);

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [retryingId, setRetryingId] = useState('');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [uploadFeedback, setUploadFeedback] = useState('');
  const [uploadFeedbackError, setUploadFeedbackError] = useState(false);

  const [file, setFile] = useState<File | null>(null);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [programme, setProgramme] = useState('');
  const [unit, setUnit] = useState('');
  const [topic, setTopic] = useState('');
  const [uploadCategory, setUploadCategory] = useState(CATEGORIES[0]);

  const [editingItem, setEditingItem] = useState<VideoItem | null>(null);

  const [editForm, setEditForm] = useState<EditForm>({
    title: '',
    description: '',
    category: CATEGORIES[0],
    programme: '',
    unit: '',
    topic: '',
  });

  async function reload() {
    setLoading(true);
    setError('');

    try {
      const [records, saved, userId] = await Promise.all([
        listNightingaleShorts(role),
        isAdmin ? Promise.resolve([]) : listSavedNightingaleShortIds(),
        getNightingaleShortsUserId(),
      ]);

      setSavedIds(saved);
      setCurrentUserId(userId);

      const playable = await Promise.all(
        records.map(async (record) => {
          try {
            return {
              ...record,
              playbackUrl: await getNightingaleShortUrl(record.storagePath),
            };
          } catch {
            return {
              ...record,
              playbackUrl: undefined,
            };
          }
        }),
      );

      setItems(playable);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Nightingale Shorts could not be loaded.',
      );
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void reload();
    // Role determines the access scope.
  }, [role]);

  const programmeOptions = useMemo(
    () => uniqueValues(items, 'programme'),
    [items],
  );

  const unitOptions = useMemo(
    () => uniqueValues(items, 'unit'),
    [items],
  );

  const topicOptions = useMemo(
    () => uniqueValues(items, 'topic'),
    [items],
  );

  const visible = useMemo(() => {
    return items.filter((item) => {
      if (
        tab === 'feed' &&
        (item.moderationStatus !== 'approved' || item.removedAt)
      ) {
        return false;
      }

      if (tab === 'mine' && item.ownerId !== currentUserId) {
        return false;
      }

      if (tab === 'saved' && !savedIds.includes(item.id)) {
        return false;
      }

      if (tab === 'all' && !isAdmin) {
        return false;
      }

      if (category !== 'All subjects' && item.category !== category) {
        return false;
      }

      if (
        programmeFilter !== 'All programmes' &&
        item.programme !== programmeFilter
      ) {
        return false;
      }

      if (unitFilter !== 'All units' && item.unit !== unitFilter) {
        return false;
      }

      if (topicFilter !== 'All topics' && item.topic !== topicFilter) {
        return false;
      }

      if (
        isAdmin &&
        statusFilter !== 'All statuses' &&
        item.moderationStatus !== statusFilter
      ) {
        return false;
      }

      const needle = search.trim().toLowerCase();

      if (!needle) return true;

      return [
        item.title,
        item.description,
        item.category,
        item.programme,
        item.unit,
        item.topic,
        item.uploaderDisplayName,
        item.uploaderRole,
        item.moderationReason,
      ].some((value) => value?.toLowerCase().includes(needle));
    });
  }, [
    items,
    tab,
    currentUserId,
    savedIds,
    isAdmin,
    category,
    programmeFilter,
    unitFilter,
    topicFilter,
    statusFilter,
    search,
  ]);

  function resetFilters() {
    setCategory('All subjects');
    setProgrammeFilter('All programmes');
    setUnitFilter('All units');
    setTopicFilter('All topics');
    setStatusFilter('All statuses');
    setSearch('');
  }

  function startEditing(item: VideoItem) {
    setEditingItem(item);

    setEditForm({
      title: item.title,
      description: item.description,
      category: item.category,
      programme: item.programme ?? '',
      unit: item.unit ?? '',
      topic: item.topic ?? '',
    });

    setError('');
    setMessage('');
  }

  function cancelEditing() {
    setEditingItem(null);

    setEditForm({
      title: '',
      description: '',
      category: CATEGORIES[0],
      programme: '',
      unit: '',
      topic: '',
    });
  }

  async function handleUpload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!file) {
      const feedback = 'Choose a video file first.';
      setUploadFeedback(feedback);
      setUploadFeedbackError(true);
      setError(feedback);
      return;
    }

    setBusy(true);
    setUploadProgress(0);
    setError('');
    setMessage('');
    setUploadFeedback('Uploading your video…');
    setUploadFeedbackError(false);

    try {
      const result = await uploadNightingaleShort(file, {
        title,
        description,
        category: uploadCategory,
        programme,
        unit,
        topic,
      }, setUploadProgress);

      const feedback = result.message || 'Your video has been uploaded and screened.';
      setMessage(feedback);
      setUploadFeedback(feedback);
      setUploadFeedbackError(false);

      setFile(null);
      setTitle('');
      setDescription('');
      setProgramme('');
      setUnit('');
      setTopic('');

      const picker = document.getElementById(
        'shorts-video-file',
      ) as HTMLInputElement | null;

      if (picker) picker.value = '';

      await reload();
    } catch (cause) {
      const feedback = cause instanceof Error
        ? cause.message
        : 'Video upload or screening failed.';
      setError(feedback);
      setUploadFeedback(feedback);
      setUploadFeedbackError(true);

      await reload();
    } finally {
      setBusy(false);
    }
  }

  async function handleEdit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    if (!editingItem) return;

    if (!editForm.title.trim()) {
      setError('Enter a title for the video.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      await updateNightingaleShort(editingItem.id, {
        title: editForm.title,
        description: editForm.description,
        category: editForm.category,
        programme: editForm.programme,
        unit: editForm.unit,
        topic: editForm.topic,
      });

      setMessage('Video details updated successfully.');
      cancelEditing();

      await reload();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Video could not be updated.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function retryScreening(item: VideoItem) {
    setRetryingId(item.id);
    setError('');
    setMessage('');

    try {
      const result = await retryNightingaleShortModeration(item.id);

      if (!result.success) {
        throw new Error(result.message || 'Automated screening could not be completed.');
      }

      setMessage(
        result.message || `Screening completed. Current status: ${formatStatus(result.status ?? 'unknown')}.`,
      );

      await reload();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Automated screening could not be retried.',
      );

      await reload();
    } finally {
      setRetryingId('');
    }
  }

  async function removeItem(item: VideoItem) {
    const confirmed = window.confirm(
      `Permanently delete "${item.title}"? This also removes its stored video file.`,
    );

    if (!confirmed) return;

    setBusy(true);
    setError('');
    setMessage('');

    try {
      await deleteNightingaleShort(item.id);

      setMessage('Video deleted.');

      if (editingItem?.id === item.id) {
        cancelEditing();
      }

      await reload();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Video could not be deleted.',
      );
    } finally {
      setBusy(false);
    }
  }

  async function saveItem(item: VideoItem) {
    const wasSaved = savedIds.includes(item.id);

    setBusy(true);
    setError('');

    try {
      await toggleSavedNightingaleShort(item.id, wasSaved);

      setSavedIds((current) =>
        wasSaved
          ? current.filter((id) => id !== item.id)
          : [...current, item.id],
      );

      setMessage(wasSaved ? 'Video removed from saved videos.' : 'Video saved.');
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Video could not be saved.',
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="shorts-workspace">
      <Eyebrow>
        {isAdmin
          ? 'PLATFORM-WIDE VIDEO GOVERNANCE'
          : 'SHORT-FORM HEALTHCARE LEARNING'}
      </Eyebrow>

      <h1>Nightingale Shorts</h1>

      <p className="muted">
        {isAdmin
          ? 'Review platform uploads and moderation.'
          : 'Watch short nursing and healthcare videos.'}
      </p>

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

      {editingItem && (
        <Card>
          <Eyebrow>EDIT VIDEO</Eyebrow>
          <h2>Update video details</h2>

          <p className="muted">
            Changes apply to the video information. The uploaded video file
            remains unchanged.
          </p>

          <form onSubmit={(event) => void handleEdit(event)}>
            <label className="field-label">
              Video title
              <input
                value={editForm.title}
                onChange={(event) =>
                  setEditForm((current) => ({
                    ...current,
                    title: event.target.value,
                  }))
                }
                maxLength={140}
                required
              />
            </label>

            <label className="field-label">
              Description
              <textarea
                rows={3}
                value={editForm.description}
                onChange={(event) =>
                  setEditForm((current) => ({
                    ...current,
                    description: event.target.value,
                  }))
                }
                maxLength={2000}
              />
            </label>

            <label className="field-label">
              Healthcare subject
              <select
                value={editForm.category}
                onChange={(event) =>
                  setEditForm((current) => ({
                    ...current,
                    category: event.target.value,
                  }))
                }
              >
                {CATEGORIES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>

            <div className="grid two">
              <label className="field-label">
                Programme
                <input
                  value={editForm.programme}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      programme: event.target.value,
                    }))
                  }
                />
              </label>

              <label className="field-label">
                Unit
                <input
                  value={editForm.unit}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      unit: event.target.value,
                    }))
                  }
                />
              </label>
            </div>

            <label className="field-label">
              Topic
              <input
                value={editForm.topic}
                onChange={(event) =>
                  setEditForm((current) => ({
                    ...current,
                    topic: event.target.value,
                  }))
                }
              />
            </label>

            <div className="button-row">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? 'Saving changes...' : 'Save changes'}
              </Button>

              <Button
                type="button"
                disabled={busy}
                onClick={cancelEditing}
              >
                Cancel
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="shorts-library">
        <div className="section-heading">
          <div>
            <Eyebrow>{isAdmin ? 'ALL SUBMISSIONS' : 'VIDEO LIBRARY'}</Eyebrow>
            <h2>{isAdmin ? 'Platform video inventory' : 'Explore videos'}</h2>
          </div>

          <div className="button-row">
            <span className="muted">
              {visible.length} matching {visible.length === 1 ? 'video' : 'videos'}
            </span>
            <Button variant="secondary" onClick={() => setShowSearch((current) => !current)}>
              {showSearch ? 'Hide search' : 'Search videos'}
            </Button>
            <Button variant="secondary" disabled={loading || busy} onClick={() => void reload()}>
              Refresh videos
            </Button>
          </div>
        </div>

        <div className="button-row shorts-tabs">
          {isAdmin ? (
            <Button
              variant={tab === 'all' ? 'primary' : 'secondary'}
              onClick={() => setTab('all')}
            >
              All uploads
            </Button>
          ) : (
            <>
              <Button
                variant={tab === 'feed' ? 'primary' : 'secondary'}
                onClick={() => setTab('feed')}
              >
                Public feed
              </Button>

              <Button
                variant={tab === 'mine' ? 'primary' : 'secondary'}
                onClick={() => setTab('mine')}
              >
                My uploads
              </Button>

              <Button
                variant={tab === 'saved' ? 'primary' : 'secondary'}
                onClick={() => setTab('saved')}
              >
                Saved videos
              </Button>
            </>
          )}
        </div>

        {showSearch && (
          <>
          <div className="grid two">
            <label className="field-label">
              Subject
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option>All subjects</option>
                {CATEGORIES.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
  
            <label className="field-label">
              Programme
              <select
                value={programmeFilter}
                onChange={(event) => setProgrammeFilter(event.target.value)}
              >
                <option>All programmes</option>
                {programmeOptions.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
  
            <label className="field-label">
              Unit
              <select
                value={unitFilter}
                onChange={(event) => setUnitFilter(event.target.value)}
              >
                <option>All units</option>
                {unitOptions.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
  
            <label className="field-label">
              Topic
              <select
                value={topicFilter}
                onChange={(event) => setTopicFilter(event.target.value)}
              >
                <option>All topics</option>
                {topicOptions.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
  
            {isAdmin && (
              <label className="field-label">
                Moderation status
                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                >
                  <option>All statuses</option>
                  {MODERATION_STATUSES.map((value) => (
                    <option key={value} value={value}>
                      {formatStatus(value)}
                    </option>
                  ))}
                </select>
              </label>
            )}
  
            <label className="field-label">
              Search
              <input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search titles, contributors, units, topics..."
              />
            </label>
          </div>
  
          <div className="button-row">
            <Button variant="secondary" onClick={resetFilters}>
              Clear filters
            </Button>
          </div>
          </>
        )}

      </Card>

      {loading ? (
        <Card>
          <p className="muted">Loading videos...</p>
        </Card>
      ) : visible.length === 0 ? (
        <EmptyState title="No videos found">
          {isAdmin
            ? 'No uploads match the selected filters.'
            : tab === 'mine'
              ? 'Your uploads will appear here, including videos awaiting screening.'
              : tab === 'saved'
                ? 'Videos you save will appear here.'
                : 'Videos that pass medical relevance screening will appear in the public feed.'}
        </EmptyState>
      ) : (
        <div className="grid two">
          {visible.map((item) => {
            const canManage = isAdmin || item.ownerId === currentUserId;
            const canRetry =
              canManage &&
              (item.moderationStatus === 'failed' ||
                item.moderationStatus === 'pending');

            return (
              <Card key={item.id}>
                {item.playbackUrl ? (
                  <video
                    className="shorts-video"
                    src={item.playbackUrl}
                    controls
                    playsInline
                    preload="metadata"
                  />
                ) : (
                  <div className="shorts-video-fallback">
                    Video preview unavailable
                  </div>
                )}

                <div className="shorts-meta-row">
                  <Status value={item.moderationStatus} />

                  <span className="muted shorts-meta">
                    {formatDuration(item.durationSeconds)} · {formatSize(item.fileSize)}
                  </span>
                </div>

                <h3>{item.title}</h3>

                <p className="muted">{item.description}</p>

                <p className="shorts-meta">
                  {item.category}
                  {item.programme ? ` · ${item.programme}` : ''}
                  {item.unit ? ` · ${item.unit}` : ''}
                  {item.topic ? ` · ${item.topic}` : ''}
                </p>

                {isAdmin && (
                  <div className="shorts-admin-meta">
                    <b>Contributor:</b>{' '}
                    {item.uploaderDisplayName ?? item.ownerId}
                    <br />

                    <b>Account type:</b>{' '}
                    {item.uploaderRole ?? 'Not recorded'}
                    <br />

                    <b>Posted:</b>{' '}
                    {new Date(item.createdAt).toLocaleString()}
                    <br />

                    {item.moderationReason && (
                      <>
                        <b>Screening result:</b>{' '}
                        {item.moderationReason}
                      </>
                    )}
                  </div>
                )}

                {item.transcript && (
                  <details className="shorts-transcript">
                    <summary>View transcript</summary>

                    <p className="muted workspace-note">
                      {item.transcript}
                    </p>
                  </details>
                )}

                <div className="button-row">
                  {!isAdmin && item.moderationStatus === 'approved' && (
                    <Button
                      disabled={busy}
                      onClick={() => void saveItem(item)}
                    >
                      {savedIds.includes(item.id)
                        ? 'Remove saved'
                        : 'Save video'}
                    </Button>
                  )}

                  {canRetry && (
                    <Button
                      variant="secondary"
                      disabled={busy || retryingId === item.id}
                      onClick={() => void retryScreening(item)}
                    >
                      {retryingId === item.id
                        ? 'Retrying screening...'
                        : 'Retry screening'}
                    </Button>
                  )}

                  {canManage && (
                    <Button
                      disabled={busy}
                      onClick={() => startEditing(item)}
                    >
                      Edit
                    </Button>
                  )}

                  {canManage && (
                    <Button
                      disabled={busy}
                      onClick={() => void removeItem(item)}
                    >
                      Delete
                    </Button>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Card className="shorts-upload">
        <Eyebrow>CONTRIBUTE A VIDEO</Eyebrow>
        <h2>Upload a healthcare learning video</h2>

        <p className="muted">
          Videos must be 30 seconds to 5 minutes and under 100 MB. Automated
          medical relevance and safety screening runs after upload. Videos that
          need review remain private.
        </p>

        {uploadFeedback && (
          <p
            className={uploadFeedbackError ? 'identity-error' : 'muted'}
            role={uploadFeedbackError ? 'alert' : 'status'}
            aria-live="polite"
          >
            {uploadFeedback}{busy && file && file.size > 6 * 1024 * 1024 ? ` ${uploadProgress}% uploaded` : ''}
          </p>
        )}

        <form onSubmit={(event) => void handleUpload(event)}>
          <label className="field-label">
            Video file
            <input
              id="shorts-video-file"
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              onChange={(event) =>
                setFile(event.target.files?.[0] ?? null)
              }
              required
            />
          </label>

          <label className="field-label">
            Video title
            <input
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={140}
              required
            />
          </label>

          <label className="field-label">
            Description
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={2000}
            />
          </label>

          <label className="field-label">
            Healthcare subject
            <select
              value={uploadCategory}
              onChange={(event) => setUploadCategory(event.target.value)}
            >
              {CATEGORIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>

          <div className="grid two">
            <label className="field-label">
              Programme (optional)
              <input
                value={programme}
                onChange={(event) => setProgramme(event.target.value)}
                placeholder="e.g. Diploma in Nursing"
              />
            </label>

            <label className="field-label">
              Unit (optional)
              <input
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                placeholder="e.g. Infection prevention"
              />
            </label>
          </div>

          <label className="field-label">
            Topic (optional)
            <input
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
            />
          </label>

          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Uploading and screening...' : 'Upload video'}
          </Button>
        </form>
      </Card>

      <p className="muted shorts-footer-note">
        Nightingale Shorts does not use likes, comments or watch-history tracking.
      </p>
    </div>
  );
}

