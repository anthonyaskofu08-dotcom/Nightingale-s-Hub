import { useEffect, useRef, useState } from 'react';
import { unzipSync } from 'fflate';
import { Button, Card } from '../../components/ui/Primitives';
import { requireSupabase } from '../../services/supabase/client';

type UploadItem = { file: File; path: string };
type Classification = { subject: string; unit: string };

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  txt: 'text/plain',
};

function extension(name: string) {
  return name.split('.').pop()?.toLowerCase() ?? '';
}

function classify(path: string, defaultSubject: string, defaultUnit: string): Classification {
  const parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
  if (parts.length >= 3) return { subject: parts[parts.length - 3], unit: parts[parts.length - 2] };
  if (parts.length === 2) return { subject: defaultSubject, unit: parts[0] || defaultUnit };
  return { subject: defaultSubject, unit: defaultUnit };
}

function base64(bytes: Uint8Array) {
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 0x8000));
  }
  return btoa(binary);
}

function friendlyError(error: unknown) {
  return error instanceof Error ? error.message : 'The upload could not be completed.';
}

export default function BulkUnitNotesUpload({ onImported }: { onImported: () => void }) {
  const folderInput = useRef<HTMLInputElement>(null);
  const [items, setItems] = useState<UploadItem[]>([]);
  const [defaultSubject, setDefaultSubject] = useState('');
  const [defaultUnit, setDefaultUnit] = useState('');
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    folderInput.current?.setAttribute('webkitdirectory', '');
    folderInput.current?.setAttribute('directory', '');
  }, []);

  function addItems(incoming: UploadItem[]) {
    setItems((current) => {
      const known = new Set(current.map((item) => item.path + '|' + item.file.name));
      return [...current, ...incoming.filter((item) => !known.has(item.path + '|' + item.file.name))];
    });
    setError('');
    setNotice('');
  }

  function addSelectedFiles(files: FileList | null) {
    if (!files) return;
    const accepted = Array.from(files)
      .filter((file) => Boolean(MIME[extension(file.name)]))
      .map((file) => ({ file, path: (file as File & { webkitRelativePath?: string }).webkitRelativePath || file.name }));
    if (!accepted.length) setError('Choose PDF, DOCX, PPTX or TXT notes.');
    else addItems(accepted);
  }

  async function addZip(file: File) {
    setError('');
    setNotice('');
    if (file.size > 100 * 1024 * 1024) {
      setError('ZIP files must be smaller than 100 MB.');
      return;
    }
    try {
      const entries = unzipSync(new Uint8Array(await file.arrayBuffer()));
      const extracted: UploadItem[] = [];
      let totalBytes = 0;
      for (const [path, bytes] of Object.entries(entries)) {
        if (!path || path.endsWith('/') || path.startsWith('__MACOSX/')) continue;
        const ext = extension(path);
        if (!MIME[ext] || path.split('/').some((part) => part === '..')) continue;
        totalBytes += bytes.byteLength;
        if (bytes.byteLength > 25 * 1024 * 1024 || totalBytes > 100 * 1024 * 1024) {
          throw new Error('The ZIP contains files that exceed the 25 MB per-file or 100 MB total limit.');
        }
        const safeName = path.split('/').pop() || 'unit-note.' + ext;
        const fileBytes = new Uint8Array(bytes);
        extracted.push({ file: new File([fileBytes], safeName, { type: MIME[ext] }), path });
        if (extracted.length > 50) throw new Error('A single import can contain up to 50 notes.');
      }
      if (!extracted.length) throw new Error('No supported PDF, DOCX, PPTX or TXT notes were found in that ZIP.');
      addItems(extracted);
      setNotice(extracted.length + ' note file(s) found in the ZIP.');
    } catch (cause) {
      setError(friendlyError(cause));
    }
  }

  async function importNotes() {
    if (!items.length || busy) return;
    if (items.length > 50) {
      setError('A single import can contain up to 50 notes.');
      return;
    }
    setBusy(true);
    setError('');
    setNotice('');
    let imported = 0;
    let duplicates = 0;
    const failures: string[] = [];
    const client = requireSupabase();

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const kind = extension(item.file.name);
      const mimeType = MIME[kind];
      const category = classify(item.path, defaultSubject.trim(), defaultUnit.trim());
      setProgress('Uploading ' + (index + 1) + ' of ' + items.length + ': ' + item.file.name);
      try {
        if (item.file.size < 1 || item.file.size > 25 * 1024 * 1024) {
          throw new Error('File must be between 1 byte and 25 MB.');
        }
        const ticket = await client.functions.invoke('bulk-import-unit-notes', {
          body: { action: 'create_upload', fileName: item.file.name, mimeType },
        });
        if (ticket.error) throw new Error(ticket.error.message);
        if (ticket.data?.error) throw new Error(ticket.data.error);
        const path = String(ticket.data?.path || '');
        const token = String(ticket.data?.token || '');
        if (!path || !token) throw new Error('A secure upload link could not be created.');

        const uploaded = await client.storage.from('platform-unit-notes').uploadToSignedUrl(
          path, token, item.file, { contentType: mimeType },
        );
        if (uploaded.error) throw uploaded.error;

        const processed = await client.functions.invoke('bulk-import-unit-notes', {
          body: {
            action: 'process_upload',
            path,
            fileName: item.file.name,
            relativePath: item.path,
            subject: category.subject,
            unit: category.unit,
          },
        });
        if (processed.error) throw new Error(processed.error.message);
        if (processed.data?.error) throw new Error(processed.data.error);
        if (processed.data?.duplicate) duplicates += 1;
        else imported += 1;
      } catch (cause) {
        failures.push(item.file.name + ': ' + friendlyError(cause));
      }
    }

    setBusy(false);
    setProgress('');
    setItems([]);
    const summary = imported + ' imported, ' + duplicates + ' duplicate(s) skipped, ' + failures.length + ' failed.';
    setNotice(summary);
    if (failures.length) setError(failures.slice(0, 5).join(' | '));
    if (imported > 0 || duplicates > 0) onImported();
  }

  return (
    <Card>
      <h2>Bulk upload unit notes</h2>
      <p className="muted">Choose a folder, a ZIP file, or several notes together. Organise folders as Subject / Unit / note file.</p>
      <div className="field-grid">
        <label className="field-label">Default subject (for files without folders)
          <input className="field-input" value={defaultSubject} maxLength={160}
            onChange={(event) => setDefaultSubject(event.target.value)} placeholder="e.g. Core Nursing Sciences" />
        </label>
        <label className="field-label">Default unit (for files without folders)
          <input className="field-input" value={defaultUnit} maxLength={160}
            onChange={(event) => setDefaultUnit(event.target.value)} placeholder="e.g. Fundamentals of Nursing" />
        </label>
      </div>
      <div className="button-row">
        <Button type="button" variant="secondary" disabled={busy} onClick={() => folderInput.current?.click()}>Choose folder</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => document.getElementById('unit-note-zip')?.click()}>Choose ZIP</Button>
        <Button type="button" variant="secondary" disabled={busy} onClick={() => document.getElementById('unit-note-files')?.click()}>Choose files</Button>
      </div>
      <input ref={folderInput} type="file" multiple accept=".pdf,.docx,.pptx,.txt" hidden onChange={(event) => addSelectedFiles(event.target.files)} />
      <input id="unit-note-files" type="file" multiple accept=".pdf,.docx,.pptx,.txt" hidden onChange={(event) => addSelectedFiles(event.target.files)} />
      <input id="unit-note-zip" type="file" accept=".zip,application/zip" hidden onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void addZip(file);
        event.target.value = '';
      }} />
      {items.length > 0 && (
        <>
          <p><b>{items.length} note file(s) selected</b></p>
          <div className="workspace-stack">
            {items.slice(0, 8).map((item, index) => {
              const category = classify(item.path, defaultSubject.trim(), defaultUnit.trim());
              return <div className="list-row" key={item.path + item.file.name + index}>
                <span>{item.path}</span>
                <small>{category.subject || 'Subject not set'} / {category.unit || 'Unit not set'}</small>
              </div>;
            })}
            {items.length > 8 && <p className="muted">And {items.length - 8} more file(s).</p>}
          </div>
          <div className="button-row">
            <Button type="button" variant="primary" disabled={busy} onClick={() => void importNotes()}>{busy ? 'Importing…' : 'Import notes'}</Button>
            <Button type="button" variant="secondary" disabled={busy} onClick={() => setItems([])}>Clear selection</Button>
          </div>
        </>
      )}
      {progress && <p role="status">{progress}</p>}
      {notice && <p role="status" className="identity-success">{notice}</p>}
      {error && <p role="alert" className="form-error">{error}</p>}
      <p className="muted">Supported: PDF, DOCX, PPTX and TXT. Up to 50 files per import; 25 MB per file. Imported notes enter the Knowledge Library as drafts while source and quality checks run.</p>
    </Card>
  );
}
