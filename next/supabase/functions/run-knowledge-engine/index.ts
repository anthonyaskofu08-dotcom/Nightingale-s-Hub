
import {
  preflight,
  respond,
} from '../_shared/core.ts';

const FUNCTION_NAMES = [
  'process-knowledge-material',
  'match-knowledge-evidence',
  'assess-knowledge-claims',
  'generate-knowledge-resources',
  'verify-knowledge-resources',
] as const;

type StageResult = {
  stage: string;
  success: boolean;
  status: number;
  result?: unknown;
  error?: string;
};

function getEnvironment() {
  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const workerSecret = Deno.env.get('KNOWLEDGE_WORKER_SECRET');

  if (!supabaseUrl || !serviceRoleKey || !workerSecret) {
    throw new Error('knowledge_engine_environment_incomplete');
  }

  return {
    supabaseUrl: supabaseUrl.replace(/\/$/, ''),
    serviceRoleKey,
    workerSecret,
  };
}

async function invokeStage(
  functionName: string,
  environment: ReturnType<typeof getEnvironment>,
): Promise<StageResult> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${environment.serviceRoleKey}`,
  };

  // The document processor has its own internal-worker authentication.
  if (functionName === 'process-knowledge-material') {
    headers['x-knowledge-worker-secret'] =
      environment.workerSecret;
  }

  const response = await fetch(
    `${environment.supabaseUrl}/functions/v1/${functionName}`,
    {
      method: 'POST',
      headers,
      body: JSON.stringify({}),
    },
  );

  const responseText = await response.text();

  let result: unknown;

  try {
    result = responseText ? JSON.parse(responseText) : null;
  } catch {
    result = responseText.slice(0, 1000);
  }

  if (!response.ok) {
    return {
      stage: functionName,
      success: false,
      status: response.status,
      result,
      error: 'The processing stage returned an unsuccessful response.',
    };
  }

  return {
    stage: functionName,
    success: true,
    status: response.status,
    result,
  };
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  if (request.method !== 'POST') {
    return respond(
      { error: 'Use POST to run the Knowledge Engine.' },
      405,
    );
  }

  try {
    const environment = getEnvironment();

    // Only trusted server-side callers can start this workflow.
    const suppliedSecret = request.headers.get(
      'x-knowledge-worker-secret',
    );

    if (
      !suppliedSecret ||
      suppliedSecret !== environment.workerSecret
    ) {
      return respond(
        { error: 'Unauthorised Knowledge Engine request.' },
        401,
      );
    }

    const results: StageResult[] = [];

    for (const functionName of FUNCTION_NAMES) {
      const stage = await invokeStage(
        functionName,
        environment,
      );

      results.push(stage);

      // Stop the pipeline if a stage cannot run successfully.
      if (!stage.success) {
        return respond(
          {
            success: false,
            completedStages: results.filter(
              (item) => item.success,
            ).length,
            failedStage: functionName,
            stages: results,
            message:
              'The Knowledge Engine stopped because a processing stage failed.',
          },
          502,
        );
      }
    }

    return respond({
      success: true,
      completedStages: results.length,
      stages: results,
      message:
        'All Knowledge Engine processing stages completed successfully.',
    });
  } catch (error) {
    console.error(
      'Knowledge Engine orchestration failed:',
      error instanceof Error
        ? error.message
        : 'Unknown error',
    );

    return respond(
      {
        success: false,
        error: 'Knowledge Engine orchestration could not be completed.',
      },
      500,
    );
  }
});
