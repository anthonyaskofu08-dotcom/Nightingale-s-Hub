import {
  preflight,
  readJson,
  respond,
  serviceClient,
  userClient,
} from "../_shared/core.ts";

const RESOURCE_TYPES = [
  "nursing_notes",
  "revision_guide",
  "clinical_explanation",
  "research_summary",
  "study_guide",
  "clinical_guideline_summary",
];

type AdminContext = {
  admin: ReturnType<typeof serviceClient>;
  actorId: string;
};

async function requireGlobalAdmin(request: Request): Promise<AdminContext> {
  const authorization = request.headers.get("Authorization");

  if (!authorization?.startsWith("Bearer ")) {
    throw new Error("unauthorized");
  }

  const user = userClient(request);
  const { data: auth, error: authError } = await user.auth.getUser();

  if (authError || !auth.user) {
    throw new Error("unauthorized");
  }

  const admin = serviceClient();

  const { data: roles, error: roleError } = await admin
    .from("role_assignments")
    .select("id")
    .eq("user_id", auth.user.id)
    .eq("role", "global_admin")
    .eq("status", "active")
    .is("institution_id", null)
    .limit(1);

  if (roleError) {
    throw new Error("authorization check failed");
  }

  if (!roles?.length) {
    throw new Error("forbidden");
  }

  return {
    admin,
    actorId: auth.user.id,
  };
}

async function writeAudit(
  admin: AdminContext["admin"],
  actorId: string,
  action: string,
  targetId: string,
  metadata: Record<string, unknown>,
) {
  const { data, error } = await admin
    .from("audit_events")
    .insert({
      actor_id: actorId,
      institution_id: null,
      action,
      target_type: "knowledge_library_resource",
      target_id: targetId,
      outcome: "attempted",
      metadata,
    })
    .select("id")
    .single();

  if (error || !data) {
    throw new Error("audit record could not be created");
  }

  return data.id;
}

async function finishAudit(
  admin: AdminContext["admin"],
  auditId: number,
  outcome: "success" | "failed",
  reason?: string,
) {
  const { data: audit, error: readError } = await admin
    .from("audit_events")
    .select("metadata")
    .eq("id", auditId)
    .maybeSingle();

  if (readError) {
    console.error("Could not read audit metadata:", readError.message);
  }

  const metadata = {
    ...(audit?.metadata && typeof audit.metadata === "object"
      ? audit.metadata
      : {}),
    ...(reason ? { failure_reason: reason.slice(0, 1000) } : {}),
  };

  const { error } = await admin
    .from("audit_events")
    .update({ outcome, metadata })
    .eq("id", auditId);

  if (error) {
    console.error("Could not finalise audit record:", error.message);
  }
}

function requiredText(
  value: unknown,
  field: string,
  min: number,
  max: number,
): string {
  if (
    typeof value !== "string" ||
    value.trim().length < min ||
    value.trim().length > max
  ) {
    throw new Error(`Invalid ${field}.`);
  }

  return value.trim();
}

Deno.serve(async (request: Request) => {
  const early = preflight(request);

  if (early) return early;

  if (request.method !== "POST") {
    return respond({ error: "Method not allowed." }, 405);
  }

  try {
    const { admin, actorId } = await requireGlobalAdmin(request);
    const body = await readJson(request, 400_000);
    const action = body.action;

    if (action === "list") {
      const { data, error } = await admin
        .from("knowledge_library_resources")
        .select(`
          id,
          title,
          slug,
          summary,
          content_markdown,
          resource_type,
          subject,
          programme_level,
          catalogue_path,
          concepts,
          privacy_check_status,
          source_check_status,
          quality_check_status,
          publication_status,
          publication_block_reason,
          generation_provider,
          generation_model,
          created_at,
          updated_at,
          published_at
        `)
        .order("created_at", { ascending: false })
        .limit(300);

      if (error) {
        throw new Error("Could not load Knowledge Library resources.");
      }

      const resourceIds = (data ?? []).map((resource) => resource.id);
      const { data: provenance, error: provenanceError } = resourceIds.length
        ? await admin.from("knowledge_resource_provenance")
            .select("resource_id,source_kind,source_reference,source_title,source_license,permission_status,verification_status")
            .in("resource_id", resourceIds)
        : { data: [], error: null };
      if (provenanceError) throw new Error("Could not load learning-resource source and permission details.");

      const sourcesByResource = new Map<string, typeof provenance>();
      for (const source of provenance ?? []) {
        const current = sourcesByResource.get(source.resource_id) ?? [];
        current.push(source);
        sourcesByResource.set(source.resource_id, current);
      }

      return respond({
        resources: (data ?? []).map((resource) => ({
          ...resource,
          contributor: "Nightingale's Hub — System-generated",
          provenance: sourcesByResource.get(resource.id) ?? [],
        })),
      });
    }

    const resourceId =
      typeof body.resourceId === "string" ? body.resourceId.trim() : "";

    if (
      !resourceId ||
      !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(resourceId)
    ) {
      throw new Error("A valid resource ID is required.");
    }

    const { data: existing, error: existingError } = await admin
      .from("knowledge_library_resources")
      .select("id, title, publication_status, resource_type")
      .eq("id", resourceId)
      .maybeSingle();

    if (existingError) {
      throw new Error("Could not retrieve the selected resource.");
    }

    if (!existing) {
      return respond({ error: "Resource not found." }, 404);
    }

    if (action === "update") {
      const title = requiredText(body.title, "title", 8, 180);
      const summary = requiredText(body.summary, "summary", 30, 900);
      const content = requiredText(
        body.content_markdown,
        "content",
        20,
        30000,
      );
      const slug = requiredText(body.slug, "slug", 3, 100)
        .toLowerCase()
        .replace(/[^a-z0-9-]/g, "-")
        .replace(/-+/g, "-")
        .replace(/^-|-$/g, "");

      if (!slug) throw new Error("A valid slug is required.");

      const resourceType = body.resource_type;

      if (
        typeof resourceType !== "string" ||
        !RESOURCE_TYPES.includes(resourceType)
      ) {
        throw new Error("Invalid resource type.");
      }

      const concepts = body.concepts;

      if (
        !Array.isArray(concepts) ||
        concepts.length > 100 ||
        !concepts.every(
          (item) =>
            typeof item === "string" &&
            item.trim().length > 0 &&
            item.trim().length <= 120,
        )
      ) {
        throw new Error("Invalid concepts list.");
      }

      const cataloguePath =
        body.catalogue_path &&
        typeof body.catalogue_path === "object" &&
        !Array.isArray(body.catalogue_path)
          ? body.catalogue_path
          : {};

      const subject =
        typeof body.subject === "string" ? body.subject.trim().slice(0, 160) : null;

      const programmeLevel =
        typeof body.programme_level === "string"
          ? body.programme_level.trim().slice(0, 100)
          : null;

      const auditId = await writeAudit(
        admin,
        actorId,
        "edit",
        resourceId,
        {
          previous_title: existing.title,
          previous_status: existing.publication_status,
        },
      );

      const { error } = await admin
        .from("knowledge_library_resources")
        .update({
          title,
          slug,
          summary,
          content_markdown: content,
          resource_type: resourceType,
          subject,
          programme_level: programmeLevel,
          catalogue_path: cataloguePath,
          concepts: concepts.map((item: string) => item.trim()),
          privacy_check_status: "pending",
          source_check_status: "pending",
          quality_check_status: "pending",
          publication_status: "draft",
          publication_block_reason:
            "Content edited by an administrator. Verification is required before publication.",
          published_at: null,
          updated_at: new Date().toISOString(),
        })
        .eq("id", resourceId);

      await finishAudit(
        admin,
        auditId,
        error ? "failed" : "success",
        error?.message,
      );

      if (error) {
        throw new Error(
          error.code === "23505"
            ? "That resource slug is already in use."
            : "The resource could not be updated.",
        );
      }

      return respond({
        success: true,
        message: "Resource updated and returned to draft for verification.",
      });
    }

    if (action === "publish") {
      if (existing.publication_status === "withdrawn") throw new Error("A withdrawn resource must be restored through an authorised review before publication.");
      const review = body.review && typeof body.review === "object" && !Array.isArray(body.review)
        ? body.review as Record<string, unknown>
        : {};
      const reviewFlags = {
        privacy: review.privacy === true,
        sourceRights: review.sourceRights === true,
        medicalRelevance: review.medicalRelevance === true,
        educationalValue: review.educationalValue === true,
        clinicalSafety: review.clinicalSafety === true,
      };

      if (Object.values(reviewFlags).some((passed) => !passed)) {
        throw new Error("Invalid review: complete every required human review check before publication.");
      }

      const { data: provenance, error: provenanceError } = await admin
        .from("knowledge_resource_provenance")
        .select("id,source_kind,source_reference,source_license,permission_status,verification_status")
        .eq("resource_id", resourceId);
      if (provenanceError || !provenance?.length) {
        throw new Error("A verified source record is required before publication.");
      }

      const sourceIsUploaded = provenance.some((item) => item.source_kind === "private_upload");
      const unverifiedSources = provenance.filter((item) => {
        if (item.source_kind === "private_upload") return false;
        return item.permission_status !== "permitted" ||
          item.verification_status !== "verified" ||
          typeof item.source_reference !== "string" || !item.source_reference.trim() ||
          typeof item.source_license !== "string" || !item.source_license.trim();
      });
      if (unverifiedSources.length) {
        throw new Error("Every external or independently authored source must have a recorded reference, rights statement and verified permission.");
      }
      if (sourceIsUploaded && reviewFlags.sourceRights !== true) {
        throw new Error("Confirm that Nightingale's Hub has permission to distribute the uploaded material.");
      }

      const { data: content, error: contentError } = await admin
        .from("knowledge_library_resources")
        .select("title,summary,content_markdown")
        .eq("id", resourceId)
        .single();
      if (contentError || !content) {
        throw new Error("The resource content could not be retrieved for privacy screening.");
      }
      const searchableContent = [content.title, content.summary, content.content_markdown].join("\n");
      const personalDataPatterns = [
        /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
        /\b(?:\+?254|0)7\d{8}\b/,
        /\b(?:\+?254|0)1\d{8}\b/,
        /\b(?:patient|client)\s*(?:name|number|no\.?|id|record)\s*[:#-]/i,
        /\b(?:national id|passport|medical record number|mrn)\s*[:#-]/i,
        /\bdate of birth\s*[:#-]/i,
      ];
      if (personalDataPatterns.some((pattern) => pattern.test(searchableContent))) {
        throw new Error("Possible patient-identifying or private personal information was detected. Remove it before publication.");
      }

      const auditId = await writeAudit(admin, actorId, "publish_manual_review", resourceId, {
        review_method: "human_global_admin_review",
        review_flags: reviewFlags,
        source_kinds: provenance.map((item) => item.source_kind),
        source_rights_confirmed: reviewFlags.sourceRights,
        ai_evaluation_used: false,
      });

      if (sourceIsUploaded) {
        const { error: permissionUpdateError } = await admin
          .from("knowledge_resource_provenance")
          .update({ permission_status: "permitted", verification_status: "verified" })
          .eq("resource_id", resourceId)
          .eq("source_kind", "private_upload");
        if (permissionUpdateError) {
          await finishAudit(admin, auditId, "failed", "Source permission could not be recorded.");
          throw new Error("Source permission could not be recorded.");
        }
      }

      const { error: publicationError } = await admin
        .from("knowledge_library_resources")
        .update({
          privacy_check_status: "passed",
          source_check_status: "passed",
          quality_check_status: "passed",
          publication_status: "published",
          publication_block_reason: null,
          published_at: new Date().toISOString(),
          updated_at: new Date().toISOString(),
        })
        .eq("id", resourceId);

      await finishAudit(
        admin,
        auditId,
        publicationError ? "failed" : "success",
        publicationError?.message,
      );
      if (publicationError) {
        throw new Error("The resource could not be published.");
      }

      return respond({
        success: true,
        message: "Resource published after recorded human review of privacy, source rights, medical relevance, educational value and clinical safety. No paid AI evaluation was used.",
      });
    }

    if (action === "withdraw") {
      const auditId = await writeAudit(
        admin,
        actorId,
        "withdraw",
        resourceId,
        {
          title: existing.title,
          previous_status: existing.publication_status,
        },
      );

      const { error } = await admin
        .from("knowledge_library_resources")
        .update({
          publication_status: "withdrawn",
          publication_block_reason: "Withdrawn by a Global Administrator.",
          updated_at: new Date().toISOString(),
        })
        .eq("id", resourceId);

      await finishAudit(
        admin,
        auditId,
        error ? "failed" : "success",
        error?.message,
      );

      if (error) throw new Error("The resource could not be withdrawn.");

      return respond({
        success: true,
        message: "Resource withdrawn from the published library.",
      });
    }

    if (action === "delete") {
      const auditId = await writeAudit(
        admin,
        actorId,
        "delete",
        resourceId,
        {
          title: existing.title,
          previous_status: existing.publication_status,
          deletion_type: "permanent",
        },
      );

      const { error } = await admin
        .from("knowledge_library_resources")
        .delete()
        .eq("id", resourceId);

      await finishAudit(
        admin,
        auditId,
        error ? "failed" : "success",
        error?.message,
      );

      if (error) {
        throw new Error("The resource could not be permanently deleted.");
      }

      return respond({
        success: true,
        message: "Resource permanently deleted.",
      });
    }

    return respond({ error: "Unsupported action." }, 400);
  } catch (error) {
    const message = error instanceof Error ? error.message : "Request failed.";

    if (message === "unauthorized") {
      return respond({ error: "Please sign in again." }, 401);
    }

    if (message === "forbidden") {
      return respond(
        { error: "An active Global Administrator role is required." },
        403,
      );
    }

    if (message === "authorization check failed") {
      return respond({ error: "Administrator access could not be verified." }, 403);
    }

    if (message.startsWith("Invalid ") || message.includes("required.")) {
      return respond({ error: message }, 400);
    }

    console.error("Knowledge Library management error:", message);
    return respond({ error: message }, 500);
  }
});

