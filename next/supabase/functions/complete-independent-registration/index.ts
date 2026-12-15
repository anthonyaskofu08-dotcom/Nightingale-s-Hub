
import { userClient } from '../_shared/core.ts';

const allowedOrigins = new Set([
  'https://nightingales-hub-preview.netlify.app',
  'https://nightigales.netlify.app',
  'http://localhost:5173',
  'http://127.0.0.1:5173',
]);

const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function respond(
  body: unknown,
  status = 200,
  origin?: string | null,
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      ...(origin && allowedOrigins.has(origin)
        ? {
            'Access-Control-Allow-Origin': origin,
            'Vary': 'Origin',
          }
        : {}),
      'Content-Type': 'application/json',
    },
  });
}

Deno.serve(async (request) => {
  const origin = request.headers.get('origin');

  if (origin && !allowedOrigins.has(origin)) {
    return respond(
      { error: 'This application origin is not configured.' },
      403,
    );
  }

  if (request.method === 'OPTIONS') {
    return new Response('ok', {
      headers: {
        ...corsHeaders,
        ...(origin
          ? {
              'Access-Control-Allow-Origin': origin,
              'Vary': 'Origin',
            }
          : {}),
      },
    });
  }

  try {
    if (request.method !== 'POST') {
      return respond({ error: 'Method not allowed.' }, 405, origin);
    }

    const user = userClient(request);
    const { data: auth, error } = await user.auth.getUser();

    if (error || !auth.user || !auth.user.email_confirmed_at) {
      return respond(
        { error: 'Verify your email before completing account setup.' },
        401,
        origin,
      );
    }

    const body = await request.json();

    const programmeId = String(
      body.programmeId ??
        auth.user.user_metadata?.programme_id ??
        '',
    );

    const levelId = String(
      body.learningLevelId ??
        auth.user.user_metadata?.learning_level_id ??
        '',
    );

    if (!programmeId || !levelId) {
      return respond(
        { error: 'Choose an available programme and academic level.' },
        400,
        origin,
      );
    }

    const { error: completionError } = await user.rpc(
      'complete_independent_registration',
      {
        p_user_id: auth.user.id,
        p_programme_id: programmeId,
        p_learning_level_id: levelId,
      },
    );

    if (completionError) {
      return respond(
        { error: 'Account setup could not be completed.' },
        400,
        origin,
      );
    }

    return respond({ complete: true }, 200, origin);
  } catch {
    return respond(
      { error: 'Account setup could not be completed.' },
      400,
      origin,
    );
  }
});
