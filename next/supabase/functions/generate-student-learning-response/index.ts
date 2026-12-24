
import {
  preflight,
  respond,
  serviceClient,
  userClient,
} from '../_shared/core.ts';

import { extractDocument } from '../_shared/documentExtractor.ts';

import {
  containsBlockedContent,
} from '../_shared/conceptExtractor.ts';

const BUCKET = 'student-study-library';
const MAX_FILE_BYTES = 25 * 1024 * 1024;
const MAX_PROMPT_CHARACTERS = 100_000;

type ResponseType = 'simplified_notes' | 'questions';

function buildInstructions(type: ResponseType): string {
  if (type === 'simplified_notes') {
    return `
Create clear, detailed, student-friendly nursing and healthcare study notes
based strictly on the supplied learning material.

Requirements:
- Explain difficult concepts in simple, understandable language.
- Preserve important clinical and academic terminology and define it.
- Organise the notes using meaningful headings and subheadings.
- Include learning objectives, key concepts, explanations, key terms,
  a concise revision summary and self-assessment questions.
- Explain clinical processes step by step where appropriate.
- Do not invent facts, references, dosages, guidelines or clinical procedures.
- If the material is unclear, incomplete or potentially unsafe, identify
  the uncertainty rather than presenting it as established fact.
- Distinguish what the source says from additional clarification.
- Do not reproduce long passages verbatim.

Return valid JSON with this structure:
{
  "title": "Notes title",
  "learning_objectives": ["..."],
  "sections": [
    { "heading": "...", "content": "..." }
  ],
  "key_terms": [
    { "term": "...", "definition": "..." }
  ],
  "additional_clarifications": ["..."],
  "uncertainties": ["..."],
  "summary": "...",
  "review_questions": [
    { "question": "...", "answer": "..." }
  ]
}
`;
  }

  return `
Create a useful nursing and healthcare question set based strictly on
the supplied learning material.

Requirements:
- Generate 10 questions covering the important concepts in the material.
- Include a mixture of multiple-choice and short-answer questions.
- Multiple-choice questions must have four options.
- Provide the correct answer and a clear explanation for every question.
- Questions must test understanding and application, not just memorisation.
- Do not invent clinical facts, dosages, guidelines or procedures.
- If the source is unclear, incomplete or potentially unsafe, flag that
  uncertainty in the explanation.
- Make the questions appropriate for nursing students.

Return valid JSON with this structure:
{
  "title": "Question set title",
  "instructions": "...",
  "questions": [
    {
      "number": 1,
      "type": "multiple_choice",
      "question": "...",
      "options": ["A. ...", "B. ...", "C. ...", "D. ..."],
      "correct_answer": "...",
      "explanation": "..."
    },
    {
      "number": 2,
      "type": "short_answer",
      "question": "...",
      "options": [],
      "correct_answer": "...",
      "explanation": "..."
    }
  ],
  "uncertainties": []
}
`;
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  if (request.method !== 'POST') {
    return respond({ error: 'Use POST.' }, 405);
  }

  try {
    const workerSecret = Deno.env.get('KNOWLEDGE_WORKER_SECRET');
    const suppliedSecret = request.headers.get(
      'x-knowledge-worker-secret',
    );

    const isInternalWorker =
      Boolean(workerSecret) &&
      Boolean(suppliedSecret) &&
      suppliedSecret === workerSecret;

    let authenticatedOwnerId: string | null = null;

    if (!isInternalWorker) {
      const caller = userClient(request);
      const { data: auth, error: authError } =
        await caller.auth.getUser();

      if (authError || !auth.user) {
        return respond({ error: 'Authentication required.' }, 401);
      }

      authenticatedOwnerId = auth.user.id;
    }

    const body = await request.json();

    const materialId = body?.material_id;
    const responseType = body?.response_type as ResponseType;

    if (
      typeof materialId !== 'string' ||
      !materialId.trim() ||
      !['simplified_notes', 'questions'].includes(responseType)
    ) {
      return respond({
        error: 'A valid material_id and response_type are required.',
      }, 400);
    }

    if (Deno.env.get('AI_FEATURES_ENABLED') !== 'true') {
      return respond({ success: false, error: 'AI-generated study notes and questions are paused while paid AI usage is disabled. Your original uploaded material remains available.' }, 503);
    }
    const openAiKey = Deno.env.get('OPENAI_API_KEY');

    if (!openAiKey) {
      return respond({
        error: 'The learning generation service is not configured.',
      }, 503);
    }

    const admin = serviceClient();

    // Internal calls identify the material, then derive its owner from
    // the database. User calls are additionally restricted to their own ID.
    let materialQuery = admin
      .from('student_materials')
      .select(
        'id, owner_id, title, file_name, storage_path, mime_type, file_size',
      )
      .eq('id', materialId);

    if (authenticatedOwnerId) {
      materialQuery = materialQuery.eq('owner_id', authenticatedOwnerId);
    }

    const { data: material, error: materialError } =
      await materialQuery.maybeSingle();

    if (materialError) {
      console.error('Material lookup failed:', materialError.message);
      return respond({
        error: 'Unable to retrieve the learning material.',
      }, 500);
    }

    if (!material) {
      return respond({
        error: 'The requested learning material was not found.',
      }, 404);
    }

    // The owner is always taken from the verified database record.
    const ownerId = material.owner_id;

    // Only trusted internal processing uses the automatic generation key.
    const generationKey = isInternalWorker
      ? responseType === 'simplified_notes'
        ? 'automatic_simplified_notes_v1'
        : 'automatic_questions_v1'
      : null;

    if (generationKey) {
      const { data: existingResponse, error: existingResponseError } =
        await admin
          .from('student_learning_responses')
          .select('*')
          .eq('material_id', material.id)
          .eq('generation_key', generationKey)
          .maybeSingle();

      if (existingResponseError) {
        return respond({
          error: 'Unable to check existing private learning notes.',
        }, 500);
      }

      if (existingResponse) {
        return respond({
          success: true,
          response: existingResponse,
          message: responseType === 'simplified_notes' ? 'Your simplified learning notes are ready.' : 'Your practice questions are ready.',
        });
      }
    }

    if (
      !material.storage_path ||
      !material.file_name ||
      !material.file_size ||
      material.file_size > MAX_FILE_BYTES
    ) {
      return respond({
        error: 'The uploaded file is missing or exceeds the supported size.',
      }, 400);
    }

    // Download from the private bucket after ownership verification.
    const { data: file, error: downloadError } = await admin
      .storage
      .from(BUCKET)
      .download(material.storage_path);

    if (downloadError || !file) {
      console.error(
        'Private material download failed:',
        downloadError?.message,
      );

      return respond({
        error: 'Unable to access the uploaded learning material.',
      }, 500);
    }

    if (file.size === 0 || file.size > MAX_FILE_BYTES) {
      return respond({
        error: 'The uploaded file has an invalid size.',
      }, 400);
    }

    const buffer = await file.arrayBuffer();

    let extraction;

    try {
      extraction = await extractDocument(
        material.file_name,
        buffer,
      );
    } catch (error) {
      const reason = error instanceof Error
        ? error.message
        : 'document_extraction_failed';

      console.error('Document extraction failed:', reason);

      return respond({
        error: 'The uploaded document could not be read.',
        reason,
      }, 422);
    }

    if (!extraction.text.trim()) {
      return respond({
        error: 'No readable text was found in this document.',
      }, 422);
    }

    // Never send material containing detected sensitive information
    // to the external generation service.
    if (containsBlockedContent(extraction.text)) {
      return respond({
        error:
          'This material appears to contain sensitive personal or patient information. Remove that information and upload a suitably anonymised copy.',
      }, 422);
    }

    if (extraction.text.length > MAX_PROMPT_CHARACTERS) {
      return respond({
        error:
          'This document is too long for one generation request. Please split it into smaller learning materials.',
      }, 422);
    }

    const model = Deno.env.get('OPENAI_MODEL') || 'gpt-4.1-mini';

    const generationResponse = await fetch(
      'https://api.openai.com/v1/chat/completions',
      {
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${openAiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model,
          temperature: 0.3,
          response_format: { type: 'json_object' },
          messages: [
            {
              role: 'system',
              content: buildInstructions(responseType),
            },
            {
              role: 'user',
              content:
                `Material title: ${material.title || material.file_name}\n\n` +
                `Extracted learning material:\n${extraction.text}`,
            },
          ],
        }),
      },
    );

    if (!generationResponse.ok) {
      const errorText = await generationResponse.text();

      console.error(
        'Learning generation provider returned:',
        generationResponse.status,
        errorText.slice(0, 1000),
      );

      return respond({
        error: 'Learning response generation failed. Please try again.',
      }, 502);
    }

    const generationData = await generationResponse.json();

    const generatedText =
      generationData?.choices?.[0]?.message?.content;

    if (
      typeof generatedText !== 'string' ||
      !generatedText.trim()
    ) {
      return respond({
        error: 'The generation service returned an empty response.',
      }, 502);
    }

    let generatedContent: Record<string, unknown>;

    try {
      generatedContent = JSON.parse(generatedText);
    } catch {
      return respond({
        error: 'The generated learning response was not valid JSON.',
      }, 502);
    }

    const generatedTitle =
      typeof generatedContent.title === 'string' &&
      generatedContent.title.trim()
        ? generatedContent.title.trim().slice(0, 250)
        : responseType === 'simplified_notes'
          ? 'Simplified Learning Notes'
          : 'Practice Questions';

    // Save only the generated response, never the original extracted text.
    // The service role performs this server-side insert after ownership
    // has been verified above.
    const { data: savedResponse, error: saveError } = await admin
      .from('student_learning_responses')
      .insert({
        material_id: material.id,
        owner_id: ownerId,
        response_type: responseType,
        title: generatedTitle,
        content: generatedContent,
        status: 'completed',
        model_name: model,
        generation_key: generationKey,
      })
      .select(
        'id, material_id, response_type, title, content, status, created_at',
      )
      .single();

    if (saveError || !savedResponse) {
      // Concurrent retries can generate the same notes at once.
      // The unique key guarantees only one saved automatic response.
      // If another request won that race, return its saved response.
      if (generationKey && saveError?.code === '23505') {
        const { data: existingResponse, error: lookupError } =
          await admin
            .from('student_learning_responses')
            .select('*')
            .eq('material_id', material.id)
            .eq('generation_key', generationKey)
            .maybeSingle();

        if (!lookupError && existingResponse) {
          return respond({
            success: true,
            response: existingResponse,
            message: responseType === 'simplified_notes' ? 'Your simplified learning notes are ready.' : 'Your practice questions are ready.',
          });
        }
      }

      console.error(
        'Private learning response save failed:',
        saveError?.message,
      );

      return respond({
        error: 'The generated response could not be saved.',
      }, 500);
    }

    return respond({
      success: true,
      response: savedResponse,
      message: responseType === 'simplified_notes'
        ? 'Your simplified learning notes are ready.'
        : 'Your practice questions are ready.',
    });
  } catch (error) {
    console.error(
      'Student learning response failed:',
      error instanceof Error ? error.message : 'Unknown error',
    );

    return respond({
      error: 'Unable to generate the learning response.',
    }, 500);
  }
});
