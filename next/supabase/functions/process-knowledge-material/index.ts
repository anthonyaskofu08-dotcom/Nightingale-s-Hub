import {
  preflight,
  respond,
  serviceClient,
  userClient,
} from "../_shared/core.ts";

import { extractDocument } from "../_shared/documentExtractor.ts";

import {
  containsBlockedContent,
  extractConceptCandidates,
} from "../_shared/conceptExtractor.ts";

const BUCKET = "student-study-library";
const MAX_FILE_SIZE = 25 * 1024 * 1024;

const ALLOWED_TYPES: Record<string, string[]> = {
  pdf: ["application/pdf"],
  txt: ["text/plain"],
  doc: ["application/msword"],
  docx: [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ],
  ppt: ["application/vnd.ms-powerpoint"],
  pptx: [
    "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  ],
};

type Job = {
  queue_id: string;
  material_id: string;
  owner_id: string;
  storage_path: string;
  file_name: string;
  mime_type: string;
  file_size: number;
};

type ReusePermission = {
  knowledge_reuse_consent: boolean;
  knowledge_reuse_scope: string;
};

type PrivacyStatus =
  | "not_checked"
  | "clear"
  | "flagged"
  | "needs_human_review";

function getExtension(name: string): string {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function isValidFile(name: string, mimeType: string): boolean {
  return Boolean(ALLOWED_TYPES[getExtension(name)]?.includes(mimeType));
}

async function sha256(buffer: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", buffer);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

Deno.serve(async (request) => {
  const option = preflight(request);
  if (option) return option;

  if (request.method !== "POST") {
    return respond({ error: "Use POST to process materials." }, 405);
  }

  try {
    const admin = serviceClient();

    // Trusted server workers may process the general queue.
    // A signed-in student may process only their own queued materials.
    const workerSecret = Deno.env.get("KNOWLEDGE_WORKER_SECRET");
    const suppliedSecret = request.headers.get(
      "x-knowledge-worker-secret",
    );

    const isInternalWorker = Boolean(workerSecret) &&
      Boolean(suppliedSecret) &&
      suppliedSecret === workerSecret;

    let ownerScope: string | null = null;

    if (!isInternalWorker) {
      const caller = userClient(request);
      const { data: auth, error: authError } = await caller.auth.getUser();

      if (authError || !auth.user) {
        return respond({ error: "Please sign in." }, 401);
      }

      const { data: role, error: roleError } = await admin
        .from("role_assignments")
        .select("id")
        .eq("user_id", auth.user.id)
        .eq("status", "active")
        .in("role", ["independent_student", "institutional_student"])
        .limit(1)
        .maybeSingle();

      if (roleError || !role) {
        return respond(
          { error: "An active student account is required." },
          403,
        );
      }

      // Never accept an owner ID from the request body.
      ownerScope = auth.user.id;
    }

    let requestedMaterialId: string | null = null;
    try {
      const body = await request.json();
      if (body?.material_id !== undefined) {
        if (
          typeof body.material_id !== "string" ||
          !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
            .test(body.material_id)
        ) {
          return respond({ error: "A valid material_id is required." }, 400);
        }
        requestedMaterialId = body.material_id;
      }
    } catch {
      // Internal scheduled workers may send an empty body and process the queue.
    }

    const { data: jobs, error: claimError } = await admin.rpc(
      "claim_knowledge_processing_jobs",
      {
        p_limit: 3,
        p_owner_id: ownerScope,
        p_material_id: requestedMaterialId,
      },
    );

    if (claimError) {
      console.error(
        "Knowledge job claim failed:",
        claimError.message,
      );

      return respond(
        { error: "Could not claim processing jobs." },
        500,
      );
    }

    if (!jobs?.length) {
      return respond({
        success: true,
        processed: 0,
        message: "There are no pending materials.",
      });
    }

    const results: Array<Record<string, unknown>> = [];

    for (const job of jobs as Job[]) {
      const { data: runRecord, error: runError } = await admin
        .from("knowledge_engine_runs")
        .insert({
          queue_id: job.queue_id,
          material_id: job.material_id,
          owner_id: job.owner_id,
          status: "processing",
          stage: "file_validation",
        })
        .select("id")
        .single();

      if (runError || !runRecord) {
        console.error(
          "Could not create processing record:",
          runError?.message,
        );

        await admin
          .from("student_materials")
          .update({
            processing_status: "failed",
            updated_at: new Date().toISOString(),
          })
          .eq("id", job.material_id);

        await admin
          .from("knowledge_processing_queue")
          .update({
            status: "failed",
            last_error: "Processing record could not be created.",
            error_code: "internal_error",
            finished_at: new Date().toISOString(),
            locked_at: null,
            locked_by: null,
          })
          .eq("id", job.queue_id);

        results.push({
          materialId: job.material_id,
          status: "failed",
          reason: "internal_error",
        });

        continue;
      }

      const completeJob = async (
        queueStatus: "completed" | "failed",
        materialStatus: "completed" | "needs_review" | "failed",
        stage:
          | "file_validation"
          | "text_extraction"
          | "privacy_screening"
          | "awaiting_concept_review"
          | "completed"
          | "failed",
        errorCode: string | null,
        privacyStatus: PrivacyStatus,
        contentHash: string | null,
      ): Promise<boolean> => {
        const now = new Date().toISOString();

        const { error: materialError } = await admin
          .from("student_materials")
          .update({
            processing_status: materialStatus,
            privacy_review_status: privacyStatus,
            content_sha256: contentHash,
            extraction_version: "knowledge-engine-v2",
            updated_at: now,
          })
          .eq("id", job.material_id);

        if (materialError) {
          console.error(
            "Material status update failed:",
            materialError.message,
          );
          return false;
        }

        const { error: queueError } = await admin
          .from("knowledge_processing_queue")
          .update({
            status: queueStatus,
            last_error: errorCode,
            error_code: errorCode,
            finished_at: now,
            locked_at: null,
            locked_by: null,
            updated_at: now,
          })
          .eq("id", job.queue_id);

        if (queueError) {
          console.error(
            "Queue update failed:",
            queueError.message,
          );
          return false;
        }

        const runStatus = materialStatus === "failed"
          ? "failed"
          : materialStatus === "needs_review"
          ? "needs_review"
          : "completed";

        const { error: runUpdateError } = await admin
          .from("knowledge_engine_runs")
          .update({
            status: runStatus,
            stage,
            error_code: errorCode,
            finished_at: now,
          })
          .eq("id", runRecord.id);

        if (runUpdateError) {
          console.error(
            "Run update failed:",
            runUpdateError.message,
          );
          return false;
        }

        return true;
      };

      try {
        // Sharing permission controls reuse in the wider Knowledge Engine.
        // It does not control private learning for the material owner.
        const { data: permission, error: permissionError } = await admin
          .from("student_materials")
          .select(
            "knowledge_reuse_consent, knowledge_reuse_scope",
          )
          .eq("id", job.material_id)
          .eq("owner_id", job.owner_id)
          .maybeSingle();

        const reuse = permission as ReusePermission | null;

        const canReuse = !permissionError &&
          reuse?.knowledge_reuse_consent === true &&
          [
            "internal_concept_learning",
            "independent_educational_generation",
          ].includes(reuse.knowledge_reuse_scope);

        if (!isValidFile(job.file_name, job.mime_type)) {
          await completeJob(
            "failed",
            "failed",
            "failed",
            "unsupported_file",
            "not_checked",
            null,
          );

          results.push({
            materialId: job.material_id,
            status: "failed",
            reason: "unsupported_file",
          });

          continue;
        }

        if (!job.file_size || job.file_size > MAX_FILE_SIZE) {
          await completeJob(
            "failed",
            "failed",
            "failed",
            "file_too_large",
            "not_checked",
            null,
          );

          results.push({
            materialId: job.material_id,
            status: "failed",
            reason: "file_too_large",
          });

          continue;
        }

        // Download only from the private student storage bucket.
        const { data: file, error: downloadError } = await admin.storage
          .from(BUCKET)
          .download(job.storage_path);

        if (downloadError || !file) {
          await completeJob(
            "failed",
            "failed",
            "failed",
            "file_unreadable",
            "not_checked",
            null,
          );

          results.push({
            materialId: job.material_id,
            status: "failed",
            reason: "file_unreadable",
          });

          continue;
        }

        const buffer = await file.arrayBuffer();

        if (
          buffer.byteLength === 0 ||
          buffer.byteLength > MAX_FILE_SIZE
        ) {
          await completeJob(
            "failed",
            "failed",
            "failed",
            buffer.byteLength === 0 ? "file_unreadable" : "file_too_large",
            "not_checked",
            null,
          );

          results.push({
            materialId: job.material_id,
            status: "failed",
            reason: buffer.byteLength === 0
              ? "file_unreadable"
              : "file_too_large",
          });

          continue;
        }

        const contentHash = await sha256(buffer);

        let extraction;

        try {
          extraction = await extractDocument(
            job.file_name,
            buffer,
          );
        } catch (extractionError) {
          const message = extractionError instanceof Error
            ? extractionError.message
            : "extraction_failed";

          const errorCode = message === "legacy_office_format_not_supported"
            ? "unsupported_file"
            : message === "extraction_limit_reached"
            ? "processing_limit_reached"
            : message === "file_size_invalid"
            ? "file_too_large"
            : "extraction_failed";

          await completeJob(
            "failed",
            "failed",
            "failed",
            errorCode,
            "not_checked",
            contentHash,
          );

          results.push({
            materialId: job.material_id,
            status: "failed",
            reason: errorCode,
          });

          continue;
        }

        // Never persist or log extracted document text.
        if (
          !extraction.text ||
          containsBlockedContent(extraction.text)
        ) {
          await completeJob(
            "failed",
            "needs_review",
            "privacy_screening",
            "privacy_flagged",
            "flagged",
            contentHash,
          );

          results.push({
            materialId: job.material_id,
            status: "needs_review",
            reason: "privacy_screening_flagged",
          });

          continue;
        }

        // AI-generated notes and questions are optional. Keep file extraction and
        // concept processing available when the paid AI budget is paused.
        if (Deno.env.get("AI_FEATURES_ENABLED") === "true") {
          // set for the material owner. The generator re-reads the source from
          // private storage and persists only the generated learning responses.
          if (
            !workerSecret || !Deno.env.get("SUPABASE_URL") ||
            !Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")
          ) {
            throw new Error("private_learning_worker_not_configured");
          }
  
          const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
          const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  
          for (const responseType of ["simplified_notes", "questions"] as const) {
            const generationResponse = await fetch(
              supabaseUrl + "/functions/v1/generate-student-learning-response",
              {
                method: "POST",
                headers: {
                  "Content-Type": "application/json",
                  "Authorization": "Bearer " + serviceRoleKey,
                  "x-knowledge-worker-secret": workerSecret,
                },
                body: JSON.stringify({
                  material_id: job.material_id,
                  response_type: responseType,
                }),
              },
            );
  
            const generationResult = await generationResponse.json().catch(() =>
              null
            );
  
            if (!generationResponse.ok || generationResult?.success !== true) {
              throw new Error(
                responseType === "simplified_notes"
                  ? "private_learning_notes_generation_failed"
                  : "private_learning_questions_generation_failed",
              );
            }
          }
  
  
        }

        // Shared concept extraction remains separately permission-gated.
        const concepts = canReuse
          ? await extractConceptCandidates(extraction.text)
          : [];

        if (concepts.length > 0) {
          const { data: existing, error: existingError } = await admin
            .from("knowledge_engine_concepts")
            .select("concept_hash")
            .eq("material_id", job.material_id);

          if (existingError) {
            throw new Error("concept_lookup_failed");
          }

          const existingHashes = new Set(
            (existing ?? []).map(
              (item: { concept_hash: string }) => item.concept_hash,
            ),
          );

          const newConcepts = concepts.filter(
            (item) => !existingHashes.has(item.conceptHash),
          );

          if (newConcepts.length > 0) {
            const rows = newConcepts.map((item) => ({
              owner_id: job.owner_id,
              material_id: job.material_id,
              concept: item.concept,
              concept_hash: item.conceptHash,
            }));

            const { error: insertError } = await admin
              .from("knowledge_engine_concepts")
              .insert(rows);

            if (insertError) {
              throw new Error("concept_storage_failed");
            }
          }
        }

        // The extracted text and original file are never returned.
        const saved = await completeJob(
          "completed",
          "completed",
          "completed",
          null,
          "clear",
          contentHash,
        );

        results.push({
          materialId: job.material_id,
          status: saved ? "completed" : "failed",
          reason: saved
            ? "concept_extraction_completed"
            : "status_update_failed",
          conceptsFound: concepts.length,
          format: extraction.format,
        });
      } catch (error) {
        console.error(
          "Material processing failed:",
          error instanceof Error ? error.message : "Unknown error",
        );

        await completeJob(
          "failed",
          "failed",
          "failed",
          "internal_error",
          "needs_human_review",
          null,
        );

        results.push({
          materialId: job.material_id,
          status: "failed",
          reason: "internal_error",
        });
      }
    }

    return respond({
      success: true,
      processed: results.length,
      results,
    });
  } catch (error) {
    console.error(
      "Knowledge Engine worker error:",
      error instanceof Error ? error.message : "Unknown error",
    );

    return respond(
      { error: "Knowledge processing could not be completed." },
      500,
    );
  }
});
