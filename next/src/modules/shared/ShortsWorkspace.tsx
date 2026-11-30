
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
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

const inputStyle: CSSProperties = {
  width: '100%',
  padding: '11px 12px',
  border: '1px solid var(--border, #d8e2ea)',
  borderRadius: 9,
  background: 'var(--surface, #fff)',
  color: 'var(--text, #17324a)',
  font: 'inherit',
  boxSizing: 'border-box',
  marginTop: 6,
};

const labelStyle: CSSProperties = {
  display: 'block',
  marginBottom: 12,
  fontSize: 13,
  fontWeight: 650,
};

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

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [retryingId, setRetryingId] = useState('');

  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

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
      setError('Choose a video file first.');
      return;
    }

    setBusy(true);
    setError('');
    setMessage('');

    try {
      const result = await uploadNightingaleShort(file, {
        title,
        description,
        category: uploadCategory,
        programme,
        unit,
        topic,
      });

      setMessage(
        result.message || 'Your video has been uploaded and screened.',
      );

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
      setError(
        cause instanceof Error
          ? cause.message
          : 'Video upload or screening failed.',
      );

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
    <>
      <Eyebrow>
        {isAdmin
          ? 'PLATFORM-WIDE VIDEO GOVERNANCE'
          : 'SHORT-FORM HEALTHCARE LEARNING'}
      </Eyebrow>

      <h1>Nightingale Shorts</h1>

      <p className="muted">
        {isAdmin
          ? 'View every upload, identify its contributor, review moderation outcomes, and manage videos across the platform.'
          : 'Watch and share short educational videos across nursing and healthcare subjects.'}
      </p>

      {error && (
        <div
          className="identity-error"
          role="alert"
          style={{ marginBottom: 14 }}
        >
          {error}
        </div>
      )}

      {message && (
        <div
          className="module-status"
          role="status"
          style={{
            padding: 14,
            borderRadius: 10,
            marginBottom: 14,
          }}
        >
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
            <label style={labelStyle}>
              Video title
              <input
                style={inputStyle}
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

            <label style={labelStyle}>
              Description
              <textarea
                style={inputStyle}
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

            <label style={labelStyle}>
              Healthcare subject
              <select
                style={inputStyle}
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
              <label style={labelStyle}>
                Programme
                <input
                  style={inputStyle}
                  value={editForm.programme}
                  onChange={(event) =>
                    setEditForm((current) => ({
                      ...current,
                      programme: event.target.value,
                    }))
                  }
                />
              </label>

              <label style={labelStyle}>
                Unit
                <input
                  style={inputStyle}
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

            <label style={labelStyle}>
              Topic
              <input
                style={inputStyle}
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

      <Card>
        <Eyebrow>CONTRIBUTE A VIDEO</Eyebrow>
        <h2>Upload a healthcare learning video</h2>

        <p className="muted">
          Registered users can upload videos between 30 seconds and 5 minutes,
          up to 100 MB. The system analyses the video itself, including spoken
          audio and visible content. Clearly medical videos are published
          automatically; unrelated, uncertain or unsafe videos are flagged and
          withheld from the public feed.
        </p>

        <form onSubmit={(event) => void handleUpload(event)}>
          <label style={labelStyle}>
            Video file
            <input
              id="shorts-video-file"
              type="file"
              accept="video/mp4,video/webm,video/quicktime"
              onChange={(event) =>
                setFile(event.target.files?.[0] ?? null)
              }
              style={{ ...inputStyle, padding: 8 }}
              required
            />
          </label>

          <label style={labelStyle}>
            Video title
            <input
              style={inputStyle}
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              maxLength={140}
              required
            />
          </label>

          <label style={labelStyle}>
            Description
            <textarea
              style={inputStyle}
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={2000}
            />
          </label>

          <label style={labelStyle}>
            Healthcare subject
            <select
              style={inputStyle}
              value={uploadCategory}
              onChange={(event) => setUploadCategory(event.target.value)}
            >
              {CATEGORIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>

          <div className="grid two">
            <label style={labelStyle}>
              Programme (optional)
              <input
                style={inputStyle}
                value={programme}
                onChange={(event) => setProgramme(event.target.value)}
                placeholder="e.g. Diploma in Nursing"
              />
            </label>

            <label style={labelStyle}>
              Unit (optional)
              <input
                style={inputStyle}
                value={unit}
                onChange={(event) => setUnit(event.target.value)}
                placeholder="e.g. Infection prevention"
              />
            </label>
          </div>

          <label style={labelStyle}>
            Topic (optional)
            <input
              style={inputStyle}
              value={topic}
              onChange={(event) => setTopic(event.target.value)}
            />
          </label>

          <Button type="submit" variant="primary" disabled={busy}>
            {busy ? 'Uploading and screening...' : 'Upload video'}
          </Button>
        </form>
      </Card>

      <Card>
        <div className="section-heading">
          <div>
            <Eyebrow>{isAdmin ? 'ALL SUBMISSIONS' : 'VIDEO LIBRARY'}</Eyebrow>
            <h2>{isAdmin ? 'Platform video inventory' : 'Explore videos'}</h2>
          </div>

          <span className="muted">
            {visible.length} matching videos
          </span>
        </div>

        <div className="button-row" style={{ marginBottom: 14 }}>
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

        <div className="grid two">
          <label style={labelStyle}>
            Subject
            <select
              style={inputStyle}
              value={category}
              onChange={(event) => setCategory(event.target.value)}
            >
              <option>All subjects</option>
              {CATEGORIES.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>

          <label style={labelStyle}>
            Programme
            <select
              style={inputStyle}
              value={programmeFilter}
              onChange={(event) => setProgrammeFilter(event.target.value)}
            >
              <option>All programmes</option>
              {programmeOptions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>

          <label style={labelStyle}>
            Unit
            <select
              style={inputStyle}
              value={unitFilter}
              onChange={(event) => setUnitFilter(event.target.value)}
            >
              <option>All units</option>
              {unitOptions.map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>

          <label style={labelStyle}>
            Topic
            <select
              style={inputStyle}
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
            <label style={labelStyle}>
              Moderation status
              <select
                style={inputStyle}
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

          <label style={labelStyle}>
            Search
            <input
              style={inputStyle}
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

          <Button
            variant="secondary"
            disabled={loading || busy}
            onClick={() => void reload()}
          >
            Refresh videos
          </Button>
        </div>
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
                    src={item.playbackUrl}
                    controls
                    playsInline
                    preload="metadata"
                    style={{
                      width: '100%',
                      borderRadius: 12,
                      background: '#0b1723',
                      aspectRatio: '16 / 9',
                      maxHeight: 360,
                    }}
                  />
                ) : (
                  <div
                    style={{
                      aspectRatio: '16 / 9',
                      display: 'grid',
                      placeItems: 'center',
                      background: '#edf3f6',
                      borderRadius: 12,
                      color: '#526b7f',
                    }}
                  >
                    Video preview unavailable
                  </div>
                )}

                <div
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    marginTop: 12,
                  }}
                >
                  <Status value={item.moderationStatus} />

                  <span className="muted" style={{ fontSize: 12 }}>
                    {formatDuration(item.durationSeconds)} Â· {formatSize(item.fileSize)}
                  </span>
                </div>

                <h3>{item.title}</h3>

                <p className="muted">{item.description}</p>

                <p style={{ fontSize: 12, color: '#526b7f' }}>
                  {item.category}
                  {item.programme ? ` Â· ${item.programme}` : ''}
                  {item.unit ? ` Â· ${item.unit}` : ''}
                  {item.topic ? ` Â· ${item.topic}` : ''}
                </p>

                {isAdmin && (
                  <div
                    style={{
                      fontSize: 12,
                      padding: 10,
                      background: '#f4f7f9',
                      borderRadius: 8,
                      marginBottom: 10,
                    }}
                  >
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
                  <details style={{ margin: '8px 0' }}>
                    <summary
                      style={{
                        cursor: 'pointer',
                        fontSize: 13,
                      }}
                    >
                      View transcript
                    </summary>

                    <p
                      className="muted"
                      style={{ whiteSpace: 'pre-wrap' }}
                    >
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

      <p className="muted" style={{ fontSize: 12, marginTop: 18 }}>
        Nightingale Shorts does not use likes, comments or watch-history tracking.
      </p>
    </>
  );
}

