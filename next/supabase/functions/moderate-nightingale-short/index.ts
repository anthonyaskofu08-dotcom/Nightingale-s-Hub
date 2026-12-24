import { preflight, respond, serviceClient, userClient } from '../_shared/core.ts';

const MODEL = Deno.env.get('GEMINI_SHORTS_MODEL') ?? 'gemini-3.8-flash';
const MAX_VIDEO_BYTES = 100 * 1024 * 1024;
const STALE_PROCESSING_MINUTES = 10;

const TRANSIENT_HTTP_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

async function fetchWithTransientRetry(
  input: string,
  init: RequestInit,
  operation: string,
  maximumAttempts = 4,
): Promise<Response> {
  let lastNetworkError: unknown = null;

  for (let attempt = 1; attempt <= maximumAttempts; attempt += 1) {
    let response: Response;
    try {
      response = await fetch(input, init);
    } catch (error) {
      lastNetworkError = error;
      if (attempt === maximumAttempts) {
        throw new Error(`${operation} could not connect after ${maximumAttempts} attempts.`);
      }
      await new Promise((resolve) => setTimeout(resolve, Math.min(1000 * (2 ** (attempt - 1)), 8000)));
      continue;
    }

    if (response.ok || !TRANSIENT_HTTP_STATUSES.has(response.status) || attempt === maximumAttempts) {
      return response;
    }

    const retryAfter = Number(response.headers.get('retry-after') ?? '');
    await response.body?.cancel().catch(() => undefined);
    const delay = Number.isFinite(retryAfter) && retryAfter > 0
      ? Math.min(retryAfter * 1000, 8000)
      : Math.min(1000 * (2 ** (attempt - 1)), 8000);
    await new Promise((resolve) => setTimeout(resolve, delay));
  }

  throw new Error(
    lastNetworkError instanceof Error
      ? `${operation} could not connect after ${maximumAttempts} attempts.`
      : `${operation} could not be completed.`,
  );
}

type ModerationResult = {
  medical_related: 'yes' | 'no' | 'uncertain';
  confidence: number;
  reason: string;
  labels: string[];
  detected_subject: string | null;
  transcript: string | null;
  serious_safety_concern: boolean;
};

function parseModelJson(value: string): ModerationResult {
  const cleaned = value.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(cleaned) as Partial<ModerationResult>;

  if (!['yes', 'no', 'uncertain'].includes(String(parsed.medical_related))) {
    throw new Error('The video classifier returned an invalid relevance label.');
  }

  const confidence = Number(parsed.confidence);
  if (!Number.isFinite(confidence) || confidence < 0 || confidence > 1) {
    throw new Error('The video classifier returned an invalid confidence score.');
  }

  return {
    medical_related: parsed.medical_related as ModerationResult['medical_related'],
    confidence,
    reason: String(parsed.reason ?? 'No moderation explanation was returned.').slice(0, 1200),
    labels: Array.isArray(parsed.labels) ? parsed.labels.map(String).slice(0, 20) : [],
    detected_subject: parsed.detected_subject
      ? String(parsed.detected_subject).slice(0, 160)
      : null,
    transcript: parsed.transcript
      ? String(parsed.transcript).slice(0, 30000)
      : null,
    serious_safety_concern: parsed.serious_safety_concern === true,
  };
}

async function uploadToGemini(
  bytes: ArrayBuffer,
  mimeType: string,
  title: string,
  apiKey: string,
) {
  const start = await fetch(
    `https://generativelanguage.googleapis.com/upload/v1beta/files?key=${apiKey}`,
    {
      method: 'POST',
      headers: {
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(bytes.byteLength),
        'X-Goog-Upload-Header-Content-Type': mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        file: { display_name: title.slice(0, 100) },
      }),
    },
  );

  if (!start.ok) {
    throw new Error(`Video-analysis upload could not start (${start.status}).`);
  }

  const uploadUrl = start.headers.get('x-goog-upload-url');
  if (!uploadUrl) {
    throw new Error('Video-analysis provider did not return an upload URL.');
  }

  const uploaded = await fetch(uploadUrl, {
    method: 'POST',
    headers: {
      'Content-Length': String(bytes.byteLength),
      'X-Goog-Upload-Offset': '0',
      'X-Goog-Upload-Command': 'upload, finalize',
    },
    body: bytes,
  });

  if (!uploaded.ok) {
    throw new Error(`Video-analysis upload failed (${uploaded.status}).`);
  }

  const payload = await uploaded.json();
  const file = payload.file ?? payload;

  if (!file.name || !file.uri) {
    throw new Error('Video-analysis provider returned incomplete file metadata.');
  }

  return file as {
    name: string;
    uri: string;
    mimeType: string;
    state?: string;
  };
}

async function waitUntilActive(fileName: string, apiKey: string) {
  for (let attempt = 0; attempt < 24; attempt += 1) {
    const response = await fetchWithTransientRetry(
      `https://generativelanguage.googleapis.com/v1beta/${fileName}?key=${apiKey}`,
      { method: 'GET' },
      'Video-analysis processing check',
    );

    if (!response.ok) {
      throw new Error(`Video-analysis processing check failed (${response.status}).`);
    }

    const payload = await response.json();
    const file = payload.file ?? payload;

    if (file.state === 'ACTIVE') return file;

    if (file.state === 'FAILED') {
      throw new Error('The video could not be processed for automated screening.');
    }

    await new Promise((resolve) => setTimeout(resolve, 3000));
  }

  throw new Error(
    'Video analysis is taking longer than expected. The upload remains unpublished.',
  );
}

async function classifyVideo(
  fileUri: string,
  mimeType: string,
  title: string,
  description: string,
  apiKey: string,
) {
  const prompt = `You are a conservative content-relevance classifier for a nursing and healthcare education platform.

Inspect the ENTIRE supplied video, including visible scenes, on-screen text and spoken audio. Decide only whether the actual content is meaningfully associated with medicine, nursing, healthcare, clinical skills, anatomy, physiology, pharmacology, midwifery, public health, mental health, rehabilitation, patient education or health sciences.

A title or description alone is not enough. Do not classify a video as medical merely because it mentions a medical word if the actual video is unrelated. A genuine healthcare demonstration, lecture, clinical explanation, health education or relevant research explanation qualifies.

Flag uncertainty. Also flag content that appears to promote dangerous clinical actions, serious misinformation or unsafe treatment instructions. Do not try to diagnose a real patient.

Context supplied by uploader:
Title: ${title}
Description: ${description}

Return ONLY valid JSON with this exact structure:
{
  "medical_related": "yes" | "no" | "uncertain",
  "confidence": number between 0 and 1,
  "reason": "brief evidence-based explanation",
  "labels": ["short subject/category labels"],
  "detected_subject": "main medical subject or null",
  "transcript": "concise transcript of useful spoken educational content, or null",
  "serious_safety_concern": boolean
}

Be conservative: choose uncertain rather than guessing. The platform automatically publishes only clearly medical videos with confidence >= 0.80 and no serious safety concern.`;

  const response = await fetchWithTransientRetry(
    `https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${apiKey}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        contents: [{
          parts: [
            { text: prompt },
            { file_data: { mime_type: mimeType, file_uri: fileUri } },
          ],
        }],
        generationConfig: {
          responseMimeType: 'application/json',
          temperature: 0.1,
        },
      }),
    },
    'Video content analysis',
  );

  if (!response.ok) {
    throw new Error(`Video content analysis failed (${response.status}) after transient retry attempts.`);
  }

  const payload = await response.json();
  const text = payload.candidates?.[0]?.content?.parts
    ?.map((part: { text?: string }) => part.text ?? '')
    .join('') ?? '';

  if (!text) {
    throw new Error('The video classifier returned an empty result.');
  }

  return parseModelJson(text);
}

Deno.serve(async (request) => {
  const cors = preflight(request);
  if (cors) return cors;

  if (request.method !== 'POST') {
    return respond({ error: 'Method not allowed.' }, 405);
  }

  let geminiFileName: string | null = null;
  let admin: ReturnType<typeof serviceClient> | null = null;
  let shortId = '';
  let claimed = false;

  try {
    const body = await request.json();
    shortId = String(body.short_id ?? '');

    if (!/^[0-9a-f-]{36}$/i.test(shortId)) {
      return respond({ error: 'A valid video ID is required.' }, 400);
    }

    const user = userClient(request);
    const { data: auth, error: authError } = await user.auth.getUser();

    if (authError || !auth.user) {
      return respond({ error: 'Sign in to continue.' }, 401);
    }

    if (Deno.env.get('AI_FEATURES_ENABLED') !== 'true') {
      return respond({ error: 'Automated Shorts moderation is paused while paid AI usage is disabled. This video will remain unpublished until moderation is available.' }, 503);
    }

    admin = serviceClient();

    const { data: short, error: shortError } = await admin
      .from('nightingale_shorts')
      .select(`
        id,
        owner_id,
        title,
        description,
        storage_path,
        mime_type,
        file_size,
        moderation_status
      `)
      .eq('id', shortId)
      .maybeSingle();

    if (shortError) {
      throw new Error('Could not retrieve the video record.');
    }

    if (!short) {
      return respond({ error: 'Video record was not found.' }, 404);
    }

    const { data: roles, error: rolesError } = await admin
      .from('role_assignments')
      .select('role')
      .eq('user_id', auth.user.id)
      .eq('role', 'global_admin')
      .eq('status', 'active');

    if (rolesError) {
      throw new Error('Could not verify video moderation permissions.');
    }

    const isGlobalAdmin = (roles ?? []).length > 0;

    if (short.owner_id !== auth.user.id && !isGlobalAdmin) {
      return respond({ error: 'You cannot moderate this video.' }, 403);
    }

    const apiKey = Deno.env.get('GEMINI_API_KEY');

    if (!apiKey) {
      throw new Error('Automated video screening is not configured.');
    }

    // Atomically claim pending or failed videos.
    // Only one concurrent request can successfully claim the same status.
    if (['pending', 'failed'].includes(short.moderation_status)) {
      const { data: claim, error: claimError } = await admin
        .from('nightingale_shorts')
        .update({
          moderation_status: 'processing',
          moderation_started_at: new Date().toISOString(),
          moderation_reason: null,
        })
        .eq('id', shortId)
        .eq('moderation_status', short.moderation_status)
        .select('id')
        .maybeSingle();

      if (claimError) {
        throw new Error('Could not claim this video for moderation.');
      }

      if (!claim) {
        return respond({
          error: 'Another screening request has already claimed this video.',
        }, 409);
      }

      claimed = true;
    } else if (short.moderation_status === 'processing') {
      // Recover a processing job only if its previous attempt is stale.
      // A null start time is also recoverable for older processing records.
      const staleBefore = new Date(
        Date.now() - STALE_PROCESSING_MINUTES * 60 * 1000,
      ).toISOString();

      const { data: claim, error: claimError } = await admin
        .from('nightingale_shorts')
        .update({
          moderation_status: 'processing',
          moderation_started_at: new Date().toISOString(),
          moderation_reason: null,
        })
        .eq('id', shortId)
        .eq('moderation_status', 'processing')
        .or(
          `moderation_started_at.is.null,moderation_started_at.lt.${staleBefore}`,
        )
        .select('id')
        .maybeSingle();

      if (claimError) {
        throw new Error('Could not recover this video for moderation.');
      }

      if (!claim) {
        return respond({
          error: 'This video is already being screened. Please try again later.',
        }, 409);
      }

      claimed = true;
    } else {
      return respond({
        error: 'This video is not awaiting moderation.',
      }, 409);
    }

    // From this point, this request owns the moderation attempt.
    const { data: signed, error: signedError } = await admin.storage
      .from('nightingale-shorts')
      .createSignedUrl(short.storage_path, 600);

    if (signedError || !signed?.signedUrl) {
      throw new Error('The uploaded video could not be accessed for screening.');
    }

    const download = await fetch(signed.signedUrl);

    if (!download.ok) {
      throw new Error('The uploaded video could not be downloaded for screening.');
    }

    const bytes = await download.arrayBuffer();

    if (bytes.byteLength <= 0 || bytes.byteLength > MAX_VIDEO_BYTES) {
      throw new Error('The uploaded video exceeds the screening size limit.');
    }

    const geminiFile = await uploadToGemini(
      bytes,
      short.mime_type,
      short.title,
      apiKey,
    );

    geminiFileName = geminiFile.name;

    const activeFile = await waitUntilActive(geminiFile.name, apiKey);

    const result = await classifyVideo(
      activeFile.uri ?? geminiFile.uri,
      short.mime_type,
      short.title,
      short.description,
      apiKey,
    );

    const publish =
      result.medical_related === 'yes' &&
      result.confidence >= 0.8 &&
      !result.serious_safety_concern;

    const status = publish ? 'approved' : 'flagged';

    const reason = result.serious_safety_concern
      ? `Safety concern: ${result.reason}`
      : result.reason;

    const { data: updatedRow, error: updateError } = await admin
      .from('nightingale_shorts')
      .update({
        moderation_status: status,
        moderation_started_at: null,
        medical_relevance:
          result.medical_related === 'yes'
            ? 'medical'
            : result.medical_related === 'no'
              ? 'non_medical'
              : 'uncertain',
        moderation_labels: result.labels,
        moderation_confidence: result.confidence,
        moderation_reason: reason,
        moderation_provider: MODEL,
        moderation_checked_at: new Date().toISOString(),
        transcript: result.transcript,
        published_at: publish ? new Date().toISOString() : null,
      })
      .eq('id', shortId)
      .eq('moderation_status', 'processing')
      .select('id')
      .maybeSingle();

    if (updateError) {
      throw new Error('The moderation result could not be saved.');
    }

    if (!updatedRow) {
      claimed = false;
      throw new Error(
        'The video moderation record changed before the result could be saved.',
      );
    }

    claimed = false;

    return respond({
      success: true,
      status,
      medical_relevance: result.medical_related,
      confidence: result.confidence,
      reason,
      message: publish
        ? 'Video passed medical relevance screening and is now public.'
        : 'Video has been flagged and is not visible in the public feed.',
    });
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : 'Video screening could not be completed.';

    // Only the request that successfully claimed the video may mark
    // its attempt as failed. Unauthorized requests cannot alter its status.
    if (admin && shortId && claimed) {
      const { error: failureUpdateError } = await admin
        .from('nightingale_shorts')
        .update({
          moderation_status: 'failed',
          moderation_started_at: null,
          moderation_reason: message.slice(0, 1200),
          moderation_checked_at: new Date().toISOString(),
          published_at: null,
        })
        .eq('id', shortId)
        .eq('moderation_status', 'processing');

      if (failureUpdateError) {
        console.error(
          'Could not save failed moderation status:',
          failureUpdateError.message,
        );
      }
    }

    console.error('Nightingale Shorts moderation error:', message);

    return respond({ error: message }, 500);
  } finally {
    const apiKey = Deno.env.get('GEMINI_API_KEY');

    if (geminiFileName && apiKey) {
      await fetch(
        `https://generativelanguage.googleapis.com/v1beta/${geminiFileName}?key=${apiKey}`,
        { method: 'DELETE' },
      ).catch(() => undefined);
    }
  }
});

