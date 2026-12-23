import type { SupabaseClient } from '@supabase/supabase-js';

const RESUMABLE_THRESHOLD = 6 * 1024 * 1024;
const CHUNK_SIZE = 6 * 1024 * 1024;
const RETRY_DELAYS = [1000, 3000, 5000, 10000];

export type UploadProgress = (percentage: number) => void;

function uploadPathKey(bucket: string, prefix: string, file: File): string {
  return `nightingale-upload-path:${bucket}:${prefix}:${file.name}:${file.size}:${file.lastModified}`;
}

export function getStableUploadPath(bucket: string, prefix: string, file: File): string {
  const key = uploadPathKey(bucket, prefix, file);
  const existing = window.localStorage.getItem(key);
  if (existing) return existing;
  const safeName = file.name.normalize('NFKD').replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_').slice(-150) || 'upload';
  const path = `${prefix ? `${prefix}/` : ''}${crypto.randomUUID()}-${safeName}`;
  window.localStorage.setItem(key, path);
  return path;
}

function encodeMetadata(value: string): string {
  const bytes = new TextEncoder().encode(value);
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function resumableEndpoint(): string {
  const configuredUrl = import.meta.env.VITE_SUPABASE_URL;
  if (!configuredUrl) throw new Error('Storage is not configured for this environment.');
  const url = new URL(configuredUrl);
  const projectMatch = url.hostname.match(/^([^.]+)\.supabase\.co$/);
  if (projectMatch) url.hostname = `${projectMatch[1]}.storage.supabase.co`;
  url.pathname = '/storage/v1/upload/resumable';
  url.search = '';
  url.hash = '';
  return url.toString();
}

function fingerprint(bucket: string, path: string, file: File): string {
  return `nightingale-upload:${bucket}:${path}:${file.name}:${file.size}:${file.lastModified}`;
}

async function accessToken(client: SupabaseClient): Promise<string> {
  const { data, error } = await client.auth.getSession();
  if (error) throw error;
  if (!data.session?.access_token) throw new Error('Your session has expired. Sign in again and retry the upload.');
  return data.session.access_token;
}

async function createUpload(
  endpoint: string,
  headers: Record<string, string>,
  bucket: string,
  path: string,
  file: File,
  contentType?: string,
): Promise<string> {
  const metadata = [
    ['bucketName', bucket],
    ['objectName', path],
    ['contentType', contentType || file.type || 'application/octet-stream'],
    ['cacheControl', '3600'],
  ].map(([key, value]) => `${key} ${encodeMetadata(value)}`).join(',');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: {
      ...headers,
      'Tus-Resumable': '1.0.0',
      'Upload-Length': String(file.size),
      'Upload-Metadata': metadata,
    },
  });
  if (!response.ok) {
    const detail = await response.text().catch(() => '');
    throw new Error(detail || `Storage could not start the upload (HTTP ${response.status}).`);
  }
  const location = response.headers.get('Location');
  if (!location) throw new Error('Storage did not return a resumable upload location.');
  return new URL(location, endpoint).toString();
}

async function readOffset(uploadUrl: string, headers: Record<string, string>): Promise<number> {
  const response = await fetch(uploadUrl, {
    method: 'HEAD',
    headers: { ...headers, 'Tus-Resumable': '1.0.0' },
  });
  if (!response.ok) {
    if (response.status === 404 || response.status === 410) return -1;
    throw new Error(`Could not resume the upload (HTTP ${response.status}).`);
  }
  const offsetHeader = response.headers.get('Upload-Offset');
  const offset = offsetHeader === null ? Number.NaN : Number(offsetHeader);
  if (!Number.isFinite(offset) || offset < 0) throw new Error('Storage returned an invalid upload position.');
  return offset;
}

function sendChunk(
  uploadUrl: string,
  headers: Record<string, string>,
  chunk: Blob,
  offset: number,
  onLoaded: (loaded: number) => void,
): Promise<number> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    request.open('PATCH', uploadUrl);
    request.setRequestHeader('Tus-Resumable', '1.0.0');
    request.setRequestHeader('Upload-Offset', String(offset));
    request.setRequestHeader('Content-Type', 'application/offset+octet-stream');
    for (const [name, value] of Object.entries(headers)) request.setRequestHeader(name, value);
    request.upload.onprogress = (event) => onLoaded(event.loaded);
    request.onerror = () => reject(new Error('Network connection interrupted. Your upload can be resumed.'));
    request.ontimeout = () => reject(new Error('Upload timed out. Your upload can be resumed.'));
    request.timeout = 120000;
    request.onload = () => {
      if (request.status === 204) {
        const offsetHeader = request.getResponseHeader('Upload-Offset');
        const nextOffset = offsetHeader === null ? offset + chunk.size : Number(offsetHeader);
        resolve(Number.isFinite(nextOffset) ? nextOffset : offset + chunk.size);
        return;
      }
      if (request.status === 409) {
        resolve(-1);
        return;
      }
      reject(new Error(request.responseText || `Storage rejected an upload chunk (HTTP ${request.status}).`));
    };
    request.send(chunk);
  });
}

export async function uploadStorageFile(
  client: SupabaseClient,
  bucket: string,
  path: string,
  file: File,
  options: { contentType?: string; cacheControl?: string; onProgress?: UploadProgress } = {},
): Promise<void> {
  if (file.size <= RESUMABLE_THRESHOLD) {
    const { error } = await client.storage.from(bucket).upload(path, file, {
      cacheControl: options.cacheControl ?? '3600',
      upsert: false,
      contentType: options.contentType || file.type || undefined,
    });
    if (error) throw error;
    window.localStorage.removeItem(uploadPathKey(bucket, path.slice(0, path.lastIndexOf('/')), file));
    options.onProgress?.(100);
    return;
  }

  const endpoint = resumableEndpoint();
  const key = fingerprint(bucket, path, file);
  const headers = {
    apikey: import.meta.env.VITE_SUPABASE_ANON_KEY ?? '',
    authorization: `Bearer ${await accessToken(client)}`,
  };
  let uploadUrl = window.localStorage.getItem(key) ?? '';
  headers.authorization = `Bearer ${await accessToken(client)}`;
  let offset = uploadUrl ? await readOffset(uploadUrl, headers) : -1;
  if (offset < 0) {
    window.localStorage.removeItem(key);
    uploadUrl = await createUpload(endpoint, headers, bucket, path, file, options.contentType);
    window.localStorage.setItem(key, uploadUrl);
    offset = 0;
  }
  if (offset > file.size) {
    window.localStorage.removeItem(key);
    throw new Error('The saved upload does not match this file. Please choose the file again.');
  }

  while (offset < file.size) {
    const end = Math.min(offset + CHUNK_SIZE, file.size);
    const chunk = file.slice(offset, end);
    let completed = false;
    let lastError: unknown;
    for (let attempt = 0; attempt <= RETRY_DELAYS.length && !completed; attempt++) {
      try {
        headers.authorization = `Bearer ${await accessToken(client)}`;
        const nextOffset = await sendChunk(
          uploadUrl,
          headers,
          chunk,
          offset,
          (loaded) => options.onProgress?.(Math.min(99, Math.floor(((offset + loaded) / file.size) * 100))),
        );
        if (nextOffset >= 0) {
          offset = nextOffset;
          completed = true;
        } else {
          offset = await readOffset(uploadUrl, headers);
          if (offset < 0) {
            uploadUrl = await createUpload(endpoint, headers, bucket, path, file, options.contentType);
            window.localStorage.setItem(key, uploadUrl);
            offset = 0;
          }
          completed = true;
        }
      } catch (error) {
        lastError = error;
        if (attempt === RETRY_DELAYS.length) break;
        await new Promise((resolve) => window.setTimeout(resolve, RETRY_DELAYS[attempt]));
        headers.authorization = `Bearer ${await accessToken(client)}`;
        const previousOffset = offset;
        const refreshed = await readOffset(uploadUrl, headers);
        if (refreshed < 0) {
          uploadUrl = await createUpload(endpoint, headers, bucket, path, file, options.contentType);
          window.localStorage.setItem(key, uploadUrl);
          offset = 0;
        } else {
          offset = refreshed;
        }
        // Re-slice from the server's confirmed offset if a chunk reached Storage
        // but its response was lost. Never resend bytes already accepted by TUS.
        if (offset !== previousOffset) completed = true;
      }
    }
    if (!completed) {
      throw new Error(`${lastError instanceof Error ? lastError.message : 'Upload paused.'} Choose the same file again to resume from where it stopped.`);
    }
    options.onProgress?.(Math.min(99, Math.floor((offset / file.size) * 100)));
  }

  window.localStorage.removeItem(key);
  window.localStorage.removeItem(uploadPathKey(bucket, path.slice(0, path.lastIndexOf('/')), file));
  options.onProgress?.(100);
}
