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
      const { data: provenance, error: provenanceError } = await admin
        .from("knowledge_resource_provenance")
        .select("id,source_kind,permission_status,verification_status")
        .eq("resource_id", resourceId);
      if (provenanceError || !provenance?.length) {
        throw new Error("A verified source record is required before publication.");
      }

      const sourceIsUploaded = provenance.some((item) => item.source_kind === "private_upload");
      if (sourceIsUploaded && body.confirmSourceRights !== true) {
        throw new Error("Confirm that publication rights for the uploaded material have been verified.");
      }
      const unverifiedSources = provenance.filter((item) =>
        item.source_kind !== "private_upload" &&
        (item.permission_status !== "permitted" || item.verification_status !== "verified")
      );
      if (unverifiedSources.length) {
        throw new Error("Every non-upload source must have verified permission before publication.");
      }

      if (sourceIsUploaded) {
        const { error: permissionUpdateError } = await admin
          .from("knowledge_resource_provenance")
          .update({ permission_status: "permitted", verification_status: "verified" })
          .eq("resource_id", resourceId)
          .eq("source_kind", "private_upload");
        if (permissionUpdateError) throw new Error("Source permission could not be recorded.");
      }

      const auditId = await writeAudit(admin, actorId, "publish_verification", resourceId, {
        source_kinds: provenance.map((item) => item.source_kind),
        source_rights_confirmed: sourceIsUploaded,
      });
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (!supabaseUrl || !serviceRoleKey) {
        await finishAudit(admin, auditId, "failed", "verification service not configured");
        throw new Error("The publication verification service is not configured.");
      }

      const verificationResponse = await fetch(
        `${supabaseUrl}/functions/v1/verify-knowledge-resources`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "Authorization": `Bearer ${serviceRoleKey}`,
            "apikey": serviceRoleKey,
          },
          body: JSON.stringify({ resource_id: resourceId }),
          signal: AbortSignal.timeout(100000),
        },
      );
      const verification = await verificationResponse.json().catch(() => null);
      const result = verification?.results?.[0];
      const published = verification?.published === 1;
      const verificationReason =
        (Array.isArray(result?.reasons) && result.reasons.length)
          ? result.reasons.filter((item: unknown) => typeof item === "string").join(" ")
          : (typeof result?.error === "string" && result.error.trim())
            ? result.error.trim()
            : (typeof result?.feedback === "string" && result.feedback.trim())
              ? result.feedback.trim()
              : (typeof verification?.error === "string" && verification.error.trim())
                ? verification.error.trim()
                : "The verifier did not return a reason.";

      await finishAudit(
        admin,
        auditId,
        published ? "success" : "failed",
        published ? undefined : verificationReason,
      );

      if (!verificationResponse.ok || !published) {
        const checks = result
          ? {
              privacyPassed: result.privacyPassed === true,
              sourcePassed: result.sourcePassed === true,
              relevancePassed: result.relevancePassed === true,
              educationalValuePassed: result.educationalValuePassed === true,
              clinicalSafetyPassed: result.clinicalSafetyPassed === true,
            }
          : undefined;

        return respond({
          error: `Verification could not be completed: ${verificationReason}`,
          verification: {
            checked: verification?.checked ?? 0,
            held: verification?.held ?? 0,
            checks,
          },
        }, 422);
      }

      return respond({ success: true, message: "Resource passed privacy, source-rights, medical relevance, educational-value and clinical-safety checks and is now published." });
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

