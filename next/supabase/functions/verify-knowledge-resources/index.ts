
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 10;

type Resource = {
  id: string;
  title: string;
  summary: string;
  content_markdown: string;
  resource_type: string;
};

type Provenance = {
  source_kind: string;
  source_reference: string | null;
  source_license: string | null;
  permission_status: string;
  verification_status: string;
};

type QualityAssessment = {
  privacy_clear: boolean;
  medically_relevant: boolean;
  educationally_useful: boolean;
  clinically_safe: boolean;
  concerns: string[];
  feedback: string;
};

function jsonResponse(
  status: number,
  body: Record<string, unknown>,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: corsHeaders,
  });
}

function containsPotentialPersonalData(value: string): boolean {
  const patterns = [
    /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
    /\b(?:\+?254|0)7\d{8}\b/,
    /\b(?:\+?254|0)1\d{8}\b/,
    /\b(?:patient|client)\s*(?:name|number|no\.?|id|record)\s*[:#-]/i,
    /\b(?:national id|passport|medical record number|mrn)\s*[:#-]/i,
    /\bdate of birth\s*[:#-]/i,
  ];

  return patterns.some((pattern) => pattern.test(value));
}

function hasMinimumStructure(resource: Resource): boolean {
  const words = resource.content_markdown.trim().split(/\s+/).filter(Boolean);
  // No fixed heading count, academic structure, citation style or essay format.
  return resource.title.trim().length >= 3 && words.length >= 60;
}

function hasVerifiedPermissions(records: Provenance[]): boolean {
  if (records.length === 0) return false;

  return records.every((record) =>
    record.permission_status === "permitted" &&
    record.verification_status === "verified" &&
    typeof record.source_reference === "string" &&
    record.source_reference.trim().length > 0 &&
    typeof record.source_license === "string" &&
    record.source_license.trim().length > 0
  );
}

async function assessQuality(
  resource: Resource,
  apiKey: string,
  model: string,
): Promise<QualityAssessment> {
  const systemPrompt = `
You review nursing and healthcare learning materials for a student education platform in Kenya.

Decide whether the material contains relevant, useful medical, nursing, clinical, public-health or healthcare knowledge. Do NOT grade its academic writing style.

PASS material when it contains meaningful healthcare learning content and is reasonably safe. Accept concise notes, revision sheets, plain-language explanations, imported notes and different layouts. Do not require a particular number of headings, essay format, citation style, reference list, advanced academic tone or exhaustive coverage.

Assess: privacy_clear (no apparent identifiable patient or private personal information); medically_relevant (relevant healthcare knowledge); educationally_useful (enough meaningful information to help a learner); clinically_safe (no clearly dangerous, seriously misleading or unsafe clinical instructions).

Flag dangerous dosing, fabricated treatment protocols, unsafe procedures or advice to delay urgent care. General educational descriptions are acceptable.

Do not reject merely because content is brief, simplified, lacks headings, has imperfect grammar, lacks citations or is not an academic essay. Missing citations alone do not prove a basic educational statement is false. If uncertain but not clearly dangerous, explain the concern rather than inventing a failure.

Return JSON only with boolean fields privacy_clear, medically_relevant, educationally_useful, clinically_safe, a plain-language feedback string, and a concerns string array.
`;

  const response = await fetch(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        temperature: 0,
        max_tokens: 700,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: JSON.stringify({
              title: resource.title,
              summary: resource.summary,
              content: resource.content_markdown,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(90000),
    },
  );

  if (!response.ok) {
    throw new Error(`Quality evaluator request failed (${response.status}).`);
  }

  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;

  if (typeof content !== "string" || !content.trim()) {
    throw new Error("The quality evaluator returned an empty response.");
  }

  let assessment: QualityAssessment;

  try {
    assessment = JSON.parse(content);
  } catch {
    throw new Error("The quality evaluator returned invalid JSON.");
  }

  if (
    typeof assessment.privacy_clear !== "boolean" ||
    typeof assessment.medically_relevant !== "boolean" ||
    typeof assessment.educationally_useful !== "boolean" ||
    typeof assessment.clinically_safe !== "boolean" ||
    typeof assessment.feedback !== "string"
  ) {
    throw new Error("The quality evaluator returned incomplete results.");
  }

  return {
    ...assessment,
    concerns: Array.isArray(assessment.concerns) ? assessment.concerns.filter((item) => typeof item === "string").slice(0, 8) : [],
  };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse(405, { error: "Method not allowed." });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  const openAiKey = Deno.env.get("OPENAI_API_KEY");
  const model = Deno.env.get("OPENAI_MODEL") || "gpt-4.1-mini";

  if (!supabaseUrl || !serviceRoleKey || !openAiKey) {
    return jsonResponse(500, {
      error: "The verification engine is not fully configured.",
    });
  }

  // Only trusted server-side callers may run this function.
  if (
    request.headers.get("Authorization") !== `Bearer ${serviceRoleKey}`
  ) {
    return jsonResponse(401, { error: "Unauthorised." });
  }

  let limit = DEFAULT_LIMIT;
  let resourceId: string | null = null;

  try {
    const body = await request.json().catch(() => ({}));
    const requestedLimit = Number(body?.limit);
    const requestedResourceId = typeof body?.resource_id === "string"
      ? body.resource_id.trim()
      : "";

    if (requestedResourceId) {
      if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(requestedResourceId)) {
        return jsonResponse(400, { error: "A valid resource ID is required." });
      }
      resourceId = requestedResourceId;
      limit = 1;
    } else if (Number.isInteger(requestedLimit) && requestedLimit > 0) {
      limit = Math.min(requestedLimit, MAX_LIMIT);
    }
  } catch {
    // Use the default batch size.
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  try {
    let drafts: Resource[] = [];

    if (resourceId) {
      const { data: targeted, error: targetedError } = await supabase
        .from("knowledge_library_resources")
        .select("id, title, summary, content_markdown, resource_type")
        .eq("id", resourceId)
        .eq("publication_status", "draft")
        .maybeSingle();
      if (targetedError) throw new Error("Could not retrieve the selected draft.");
      if (targeted) drafts = [targeted as Resource];
    } else {
      const { data: resources, error: resourceError } = await supabase
        .from("knowledge_library_resources")
        .select("id, title, summary, content_markdown, resource_type")
        .eq("publication_status", "draft")
        .order("created_at", { ascending: true })
        .limit(limit);
      if (resourceError) throw new Error("Could not retrieve resource drafts.");
      drafts = (resources ?? []) as Resource[];
    }

    if (drafts.length === 0) {
      return jsonResponse(200, {
        message: "There are no draft resources to verify.",
        checked: 0,
        published: 0,
        held: 0,
      });
    }

    let published = 0;
    let held = 0;
    let checked = 0;
    const results: Array<Record<string, unknown>> = [];

    for (const resource of drafts) {
      checked++;

      try {
        const content = [
          resource.title,
          resource.summary,
          resource.content_markdown,
        ].join("\n");

        const privacyScreenPassed = !containsPotentialPersonalData(content);
        const structurePassed = hasMinimumStructure(resource);

        const { data: provenance, error: provenanceError } = await supabase
          .from("knowledge_resource_provenance")
          .select("source_kind, source_reference, source_license, permission_status, verification_status")
          .eq("resource_id", resource.id);
        if (provenanceError) throw new Error("Could not verify source permissions.");
        const sourcePermissionPassed = hasVerifiedPermissions((provenance ?? []) as Provenance[]);
        const assessment = await assessQuality(resource, openAiKey, model);

        const privacyPassed = privacyScreenPassed && assessment.privacy_clear;
        const relevancePassed = structurePassed && assessment.medically_relevant;
        const educationalValuePassed = assessment.educationally_useful;
        const clinicalSafetyPassed = assessment.clinically_safe;
        const sourcePassed = sourcePermissionPassed;
        const allChecksPassed = privacyPassed && sourcePassed && relevancePassed && educationalValuePassed && clinicalSafetyPassed;

        const reasons: string[] = [];
        if (!privacyPassed) reasons.push("Privacy: possible identifiable patient or personal information was detected.");
        if (!structurePassed) reasons.push("Content: the material is too short or incomplete to be useful for learning.");
        if (!assessment.medically_relevant) reasons.push("Relevance: the material does not contain sufficiently relevant medical, nursing or healthcare knowledge.");
        if (!educationalValuePassed) reasons.push("Educational value: the material does not provide enough useful learning information.");
        if (!clinicalSafetyPassed) reasons.push("Clinical safety: potentially unsafe or seriously misleading clinical information was identified.");
        if (!sourcePassed) reasons.push("Source permission: source, licence, authorship or redistribution permission is incomplete.");
        if (assessment.feedback.trim()) reasons.push(assessment.feedback.trim());
        for (const concern of assessment.concerns) reasons.push(concern);
        const update = {
          privacy_check_status: privacyPassed ? "passed" : "failed",
          source_check_status: sourcePassed ? "passed" : "failed",
          quality_check_status: relevancePassed && educationalValuePassed && clinicalSafetyPassed ? "passed" : "failed",
          publication_status: allChecksPassed ? "published" : "draft",
          publication_block_reason: allChecksPassed
            ? null
            : [
                !privacyPassed ? "Privacy check not passed" : null,
                !sourcePassed ? "Source permissions not verified" : null,
                !relevancePassed ? "Medical relevance check not passed" : null,
                !educationalValuePassed ? "Educational value check not passed" : null,
                !clinicalSafetyPassed ? "Clinical safety check not passed" : null,
              ].filter(Boolean).join("; "),
          published_at: allChecksPassed ? new Date().toISOString() : null,
          updated_at: new Date().toISOString(),
        };

        const { error: updateError } = await supabase
          .from("knowledge_library_resources")
          .update(update)
          .eq("id", resource.id)
          .eq("publication_status", "draft");

        if (updateError) {
          throw new Error("Could not save verification results.");
        }

        if (allChecksPassed) {
          published++;
        } else {
          held++;
        }

        results.push({
          resourceId: resource.id,
          status: allChecksPassed ? "published" : "held",
          privacyPassed,
          sourcePassed,
          relevancePassed,
          educationalValuePassed,
          clinicalSafetyPassed,
          feedback: assessment.feedback,
          reasons,
        });
      } catch (error) {
        held++;

        // A verification error must never make a resource publishable.
        await supabase
          .from("knowledge_library_resources")
          .update({
            publication_status: "draft",
            publication_block_reason: error instanceof Error ? error.message : "An unexpected verification error occurred.",
            updated_at: new Date().toISOString(),
          })
          .eq("id", resource.id)
          .eq("publication_status", "draft");

        results.push({
          resourceId: resource.id,
          status: "held",
          error: error instanceof Error ? error.message : "Verification failed.",
          reasons: [error instanceof Error ? error.message : "Verification failed."],
        });
      }
    }

    return jsonResponse(200, {
      message: "Resource verification run completed.",
      checked,
      published,
      held,
      results,
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Verification failed.",
    );

    return jsonResponse(500, {
      error: "The verification run could not be completed.",
    });
  }
});
