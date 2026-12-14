import {
  preflight,
  readJson,
  respond,
  serviceClient,
  userClient,
} from "../_shared/core.ts";
import { extractDocument } from "../_shared/documentExtractor.ts";

const BUCKET = "platform-unit-notes";
const MAX_FILE_SIZE = 25 * 1024 * 1024;
const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  pptx: "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  txt: "text/plain",
};

function extension(name: string) {
  return name.split(".").pop()?.toLowerCase() ?? "";
}

function clean(value: unknown, max: number) {
  return typeof value === "string" ? value.trim().replace(/\s+/g, " ").slice(0, max) : "";
}

async function fingerprint(value: string) {
  const bytes = new TextEncoder().encode(value.trim().toLowerCase().replace(/\s+/g, " "));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest)).map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function requireGlobalAdmin(request: Request) {
  const caller = userClient(request);
  const { data: auth, error: authError } = await caller.auth.getUser();
  if (authError || !auth.user) throw new Error("unauthorized");

  const admin = serviceClient();
  const { data: role, error: roleError } = await admin.from("role_assignments")
    .select("id").eq("user_id", auth.user.id).eq("role", "global_admin")
    .eq("status", "active").is("institution_id", null).limit(1).maybeSingle();
  if (roleError) throw new Error("authorization check failed");
  if (!role) throw new Error("forbidden");
  return { admin, actorId: auth.user.id };
}

Deno.serve(async (request: Request) => {
  const early = preflight(request);
  if (early) return early;
  if (request.method !== "POST") return respond({ error: "Method not allowed." }, 405);

  let cleanupAdmin: ReturnType<typeof serviceClient> | null = null;
  let cleanupPath: string | null = null;
  let preserveSource = false;

  try {
    const { admin, actorId } = await requireGlobalAdmin(request);
    cleanupAdmin = admin;
    const body = await readJson(request, 1024 * 1024);
    const action = body.action;

    if (action === "create_upload") {
      const fileName = clean(body.fileName, 180);
      const ext = extension(fileName);
      const mimeType = clean(body.mimeType, 120);
      if (!fileName || !TYPES[ext] || TYPES[ext] !== mimeType) {
        return respond({ error: "Choose a supported PDF, DOCX, PPTX or TXT file." }, 400);
      }

      const { data: buckets, error: bucketListError } = await admin.storage.listBuckets();
      if (bucketListError) throw new Error("Secure upload storage is unavailable.");
      const existingBucket = (buckets ?? []).find((bucket) => bucket.name === BUCKET);
      if (!existingBucket) {
        const { error: createBucketError } = await admin.storage.createBucket(BUCKET, {
          public: false,
          fileSizeLimit: "25MiB",
          allowedMimeTypes: Object.values(TYPES),
        });
        if (createBucketError) throw new Error("Secure upload storage could not be prepared.");
      } else {
        // Never trust an existing bucket's previous visibility or upload limits.
        const { error: updateBucketError } = await admin.storage.updateBucket(BUCKET, {
          public: false,
          fileSizeLimit: "25MiB",
          allowedMimeTypes: Object.values(TYPES),
        });
        if (updateBucketError) throw new Error("The unit-notes bucket must be private and restricted to supported document types.");
      }

      const path = "global-admin/" + actorId + "/" + crypto.randomUUID() + "." + ext;
      const { data, error } = await admin.storage.from(BUCKET).createSignedUploadUrl(path);
      if (error || !data?.token) throw new Error("A secure upload link could not be created.");
      return respond({ success: true, path, token: data.token });
    }

    if (action === "process_upload") {
      const path = clean(body.path, 500);
      const fileName = clean(body.fileName, 180);
      const ext = extension(fileName);
      if (!path.startsWith("global-admin/" + actorId + "/") || !TYPES[ext] || extension(path) !== ext) {
        return respond({ error: "The uploaded file could not be verified." }, 400);
      }
      cleanupPath = path;

      const { data: source, error: downloadError } = await admin.storage.from(BUCKET).download(path);
      if (downloadError || !source) throw new Error("The uploaded file could not be read.");
      if (source.size < 1 || source.size > MAX_FILE_SIZE) {
        await admin.storage.from(BUCKET).remove([path]);
        cleanupPath = null;
        return respond({ error: "Files must be between 1 byte and 25 MB." }, 400);
      }

      const extracted = await extractDocument(fileName, await source.arrayBuffer());
      const sourceText = extracted.text.replace(/\u0000/g, "").trim();
      if (sourceText.length < 100) {
        await admin.storage.from(BUCKET).remove([path]);
        cleanupPath = null;
        return respond({ error: "Not enough readable text was found in this file." }, 422);
      }

      const titleBase = fileName.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim();
      const title = (titleBase.length >= 8 ? titleBase : "Nursing unit note - " + titleBase).slice(0, 180);
      const subject = clean(body.subject, 160) || null;
      const unit = clean(body.unit, 160) || null;
      const topic = titleBase.slice(0, 160) || null;
      const content = sourceText.slice(0, 30000);
      const summary = sourceText.replace(/\s+/g, " ").slice(0, 850);
      const hash = await fingerprint(sourceText);
      const { data: existing, error: duplicateError } = await admin.from("knowledge_library_resources")
        .select("id,title").eq("content_fingerprint", hash).maybeSingle();
      if (duplicateError) throw new Error("Duplicate checking is temporarily unavailable.");
      if (existing) {
        await admin.storage.from(BUCKET).remove([path]);
        cleanupPath = null;
        return respond({ success: true, duplicate: true, resource: existing });
      }

      const slugBase = title.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 65) || "unit-note";
      const { data: resource, error: insertError } = await admin.from("knowledge_library_resources").insert({
        title,
        slug: slugBase + "-" + hash.slice(0, 12),
        summary,
        content_markdown: "# " + title + "\n\n" + content,
        resource_type: "nursing_notes",
        subject,
        programme_level: "Diploma and degree nursing",
        catalogue_path: { subject, unit, topic, source_file: fileName },
        concepts: topic ? [topic] : [],
        content_fingerprint: hash,
        privacy_check_status: "pending",
        source_check_status: "pending",
        quality_check_status: "pending",
        publication_status: "draft",
        publication_block_reason: "Imported note is awaiting source-permission, privacy and quality checks.",
      }).select("id,title").single();
      if (insertError || !resource) throw new Error("The note could not be added to the Knowledge Library.");

      const { error: provenanceError } = await admin.from("knowledge_resource_provenance").insert({
        resource_id: resource.id,
        source_kind: "private_upload",
        source_reference: path,
        source_title: fileName,
        source_license: "Uploaded by a Global Administrator; distribution permission has not yet been verified.",
        permission_status: "unverified",
        verification_status: "pending",
      });
      if (provenanceError) {
        await admin.from("knowledge_library_resources").delete().eq("id", resource.id);
        throw new Error("The note was extracted, but its source record could not be saved.");
      }

      const { error: auditError } = await admin.from("audit_events").insert({
        actor_id: actorId,
        institution_id: null,
        action: "bulk_import_unit_note",
        target_type: "knowledge_library_resource",
        target_id: resource.id,
        outcome: "success",
        metadata: { source_file: fileName, subject, unit, format: extracted.format, characters: extracted.characters },
      });
      if (auditError) {
        await admin.from("knowledge_resource_provenance").delete().eq("resource_id", resource.id);
        await admin.from("knowledge_library_resources").delete().eq("id", resource.id);
        throw new Error("The import audit record could not be saved. The note was rolled back.");
      }

      preserveSource = true;
      cleanupPath = null;
      return respond({ success: true, duplicate: false, resource, subject, unit });
    }

    return respond({ error: "Unknown upload action." }, 400);
  } catch (error) {
    if (cleanupAdmin && cleanupPath && !preserveSource) {
      const { error: cleanupError } = await cleanupAdmin.storage.from(BUCKET).remove([cleanupPath]);
      if (cleanupError) console.error("Failed upload cleanup requires reconciliation:", cleanupError.message);
    }
    const message = error instanceof Error ? error.message : "Upload failed.";
    if (message === "unauthorized") return respond({ error: "Please sign in again." }, 401);
    if (message === "forbidden") return respond({ error: "An active Global Administrator role is required." }, 403);
    if (message === "authorization check failed") return respond({ error: "Administrator access could not be verified." }, 403);
    console.error("Bulk unit-note import failed:", message);
    return respond({ error: message }, 500);
  }
});
