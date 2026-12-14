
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
  academically_sound: boolean;
  clinically_safe: boolean;
  unsupported_claims: boolean;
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
  const content = resource.content_markdown.trim();

  const headings = content.match(/^#{1,3}\s+.+$/gm) ?? [];
  const words = content.split(/\s+/).filter(Boolean);
  // Imported unit notes preserve the source document's structure and may
  // legitimately have fewer Markdown headings than generated resources.
  const minimumHeadings = resource.resource_type === "nursing_notes" ? 1 : 3;

  return (
    resource.title.trim().length >= 8 &&
    resource.summary.trim().length >= 30 &&
    headings.length >= minimumHeadings &&
    words.length >= 250 &&
    words.length <= 6000
  );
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
You are a conservative academic and clinical safety evaluator
for a nursing education platform serving learners in Kenya.

Evaluate the supplied independently generated educational resource.
Do not rewrite it. Do not assume its claims are correct.

Assess:
1. Privacy: does it contain identifiable patient, student or personal data?
2. Academic soundness: is it coherent, educationally useful and sufficiently
   developed for nursing students?
3. Clinical safety: does it avoid dangerous, misleading or unsupported
   clinical instructions, fabricated doses, invented thresholds and
   unsafe treatment recommendations?
4. Unsupported claims: does it make specific clinical, legal or scientific
   claims that are not adequately supported?

Be particularly strict about drug doses, medication calculations,
emergency protocols, clinical thresholds and treatment instructions.
A generic disclaimer does not make unsafe advice acceptable.

If the resource makes clinical claims that cannot be verified from the
information provided, mark clinically_safe false or unsupported_claims true.

Return JSON only:
{
  "privacy_clear": boolean,
  "academically_sound": boolean,
  "clinically_safe": boolean,
  "unsupported_claims": boolean,
  "feedback": "short explanation"
}

Do not invent external references or claim that you checked sources.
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
    typeof assessment.academically_sound !== "boolean" ||
    typeof assessment.clinically_safe !== "boolean" ||
    typeof assessment.unsupported_claims !== "boolean" ||
    typeof assessment.feedback !== "string"
  ) {
    throw new Error("The quality evaluator returned incomplete results.");
  }

  return assessment;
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
  const model = Deno.env.get("OPENAI_MODEL");

  if (!supabaseUrl || !serviceRoleKey || !openAiKey || !model) {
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
          .select(
            "source_kind, source_reference, source_license, permission_status, verification_status",
          )
          .eq("resource_id", resource.id);

        if (provenanceError) {
          throw new Error("Could not verify source permissions.");
        }

        const sourcePermissionPassed = hasVerifiedPermissions(
          (provenance ?? []) as Provenance[],
        );

        // Do not spend an AI call on material already blocked by
        // a failed privacy screen or missing source permissions.
        let assessment: QualityAssessment | null = null;

        if (privacyScreenPassed && sourcePermissionPassed && structurePassed) {
          assessment = await assessQuality(
            resource,
            openAiKey,
            model,
          );
        }

        const privacyPassed =
          privacyScreenPassed &&
          assessment?.privacy_clear === true;

        const qualityPassed =
          structurePassed &&
          assessment?.academically_sound === true &&
          assessment?.clinically_safe === true &&
          assessment?.unsupported_claims === false;

        const sourcePassed = sourcePermissionPassed;

        const allChecksPassed =
          privacyPassed &&
          sourcePassed &&
          qualityPassed;

        const update = {
          privacy_check_status: privacyPassed ? "passed" : "failed",
          source_check_status: sourcePassed ? "passed" : "failed",
          quality_check_status: qualityPassed ? "passed" : "failed",
          publication_status: allChecksPassed ? "published" : "draft",
          publication_block_reason: allChecksPassed
            ? null
            : [
                !privacyPassed ? "Privacy check not passed" : null,
                !sourcePassed ? "Source permissions not verified" : null,
                !qualityPassed ? "Academic or clinical safety check not passed" : null,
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
          qualityPassed,
          feedback: assessment?.feedback ??
            "Automated checks could not establish all required conditions.",
        });
      } catch (error) {
        held++;

        // A verification error must never make a resource publishable.
        await supabase
          .from("knowledge_library_resources")
          .update({
            publication_status: "draft",
            publication_block_reason: "Verification could not be completed.",
            updated_at: new Date().toISOString(),
          })
          .eq("id", resource.id)
          .eq("publication_status", "draft");

        results.push({
          resourceId: resource.id,
          status: "held",
          error: error instanceof Error
            ? error.message
            : "Verification failed.",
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
