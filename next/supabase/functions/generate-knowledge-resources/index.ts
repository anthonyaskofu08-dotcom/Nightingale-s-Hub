
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Content-Type": "application/json",
};

const MAX_CONCEPTS_PER_RUN = 5;
const GENERATION_VERSION = "nursing-resource-v1";

type ConceptRow = {
  id: string;
  concept: string;
  concept_hash: string;
  material_id: string;
};

type GeneratedResource = {
  title: string;
  summary: string;
  content_markdown: string;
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

function normaliseConcept(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function makeSlug(title: string, fingerprint: string): string {
  const titlePart = title
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 65);

  return `${titlePart || "nursing-resource"}-${fingerprint.slice(0, 10)}`;
}

// This is a conservative screening check, not proof that content is safe.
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

async function generateResource(
  concept: string,
  apiKey: string,
  model: string,
): Promise<GeneratedResource> {
  const systemPrompt = `
You are an educational nursing content writer for Nightingale's Hub,
a nursing education platform serving learners in Kenya.

Create an original, clear, academically responsible learning resource
about the supplied generic nursing concept.

Important requirements:
- You receive only a generic concept label, never a source document.
- Write independently. Do not claim to quote or reproduce any source.
- Do not invent citations, journal articles, authors, DOIs or guidelines.
- Do not invent drug doses, treatment protocols or clinical thresholds.
- Distinguish general educational principles from local clinical protocols.
- Use clear professional English suitable for diploma and degree nursing
  students.
- Explain clinical relevance and nursing responsibilities accurately.
- If a detail depends on local policy or current evidence, say so.
- Do not include patient stories containing identifiable information.
- Do not present the resource as a substitute for current clinical guidelines.
- Return valid JSON only, with title, summary and content_markdown fields.

The Markdown should use useful headings and, where appropriate:
1. Meaning and overview
2. Relevant principles or underlying science
3. Relevance to nursing practice
4. Assessment and considerations
5. General nursing responsibilities and interventions
6. Patient and family education
7. Safety considerations
8. Key learning points
9. Short self-assessment questions

Adapt the sections to the concept. Do not force irrelevant sections.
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
        temperature: 0.2,
        max_tokens: 3000,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: systemPrompt },
          {
            role: "user",
            content: `Create an original nursing learning resource about this concept: ${concept}`,
          },
        ],
      }),
      signal: AbortSignal.timeout(90000),
    },
  );

  if (!response.ok) {
    throw new Error(`AI provider request failed (${response.status}).`);
  }

  const result = await response.json();
  const content = result?.choices?.[0]?.message?.content;

  if (typeof content !== "string" || !content.trim()) {
    throw new Error("The resource generator returned an empty response.");
  }

  let parsed: GeneratedResource;

  try {
    parsed = JSON.parse(content);
  } catch {
    throw new Error("The resource generator returned invalid structured content.");
  }

  if (
    typeof parsed.title !== "string" ||
    typeof parsed.summary !== "string" ||
    typeof parsed.content_markdown !== "string"
  ) {
    throw new Error("The generated resource is missing required fields.");
  }

  const title = parsed.title.trim();
  const summary = parsed.summary.trim();
  const markdown = parsed.content_markdown.trim();

  if (
    title.length < 8 ||
    title.length > 180 ||
    summary.length < 30 ||
    summary.length > 900 ||
    markdown.length < 500 ||
    markdown.length > 30000
  ) {
    throw new Error("The generated resource did not meet content-length checks.");
  }

  return {
    title,
    summary,
    content_markdown: markdown,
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
  if (Deno.env.get("AI_FEATURES_ENABLED") !== "true") {
    return jsonResponse(503, { error: "AI resource generation is paused. Existing Library content and manual review/publication remain available." });
  }
  const openAiKey = Deno.env.get("OPENAI_API_KEY");
  const model = Deno.env.get("OPENAI_MODEL");

  if (!supabaseUrl || !serviceRoleKey || !openAiKey || !model) {
    return jsonResponse(500, {
      error: "The resource generator is not fully configured.",
    });
  }

  // Trusted server-side invocation only. Never expose the service-role
  // key in browser code or client-side environment variables.
  const authorization = request.headers.get("Authorization");

  if (authorization !== `Bearer ${serviceRoleKey}`) {
    return jsonResponse(401, { error: "Unauthorised." });
  }

  const supabase = createClient(supabaseUrl, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  try {
    // Only generic concept labels and internal IDs are retrieved.
    // Original documents and extracted text are never selected or sent.
    const { data: concepts, error: conceptError } = await supabase
      .from("knowledge_engine_concepts")
      .select("id, concept, concept_hash, material_id")
      .limit(50);

    if (conceptError) {
      throw new Error("Could not retrieve eligible learning concepts.");
    }

    const conceptRows = (concepts ?? []) as ConceptRow[];

    if (conceptRows.length === 0) {
      return jsonResponse(200, {
        message: "There are no learning concepts to process.",
        generated: 0,
        skipped: 0,
      });
    }

    const materialIds = [
      ...new Set(
        conceptRows
          .map((item) => item.material_id)
          .filter((id): id is string => Boolean(id)),
      ),
    ];

    if (materialIds.length === 0) {
      return jsonResponse(200, {
        message: "No eligible source materials were found.",
        generated: 0,
        skipped: conceptRows.length,
      });
    }

    // Verify one-time consent and permitted reuse scope again.
    const { data: materials, error: materialError } = await supabase
      .from("student_materials")
      .select(
        "id, knowledge_reuse_consent, knowledge_reuse_scope",
      )
      .in("id", materialIds);

    if (materialError) {
      throw new Error("Could not verify learning reuse permissions.");
    }

    const eligibleMaterialIds = new Set(
      (materials ?? [])
        .filter((material) =>
          material.knowledge_reuse_consent === true &&
          [
            "internal_concept_learning",
            "independent_educational_generation",
          ].includes(material.knowledge_reuse_scope)
        )
        .map((material) => material.id),
    );

    const eligibleConcepts = conceptRows
      .filter((item) =>
        item.material_id && eligibleMaterialIds.has(item.material_id)
      )
      .slice(0, MAX_CONCEPTS_PER_RUN);

    let generated = 0;
    let skipped = conceptRows.length - eligibleConcepts.length;
    const failures: string[] = [];

    for (const item of eligibleConcepts) {
      try {
        const concept = item.concept.trim();

        if (!concept || concept.length > 160) {
          skipped++;
          continue;
        }

        const fingerprint = await sha256(
          `${GENERATION_VERSION}|${normaliseConcept(concept)}`,
        );

        // Prevent duplicate resources for the same concept/version.
        const { data: existing, error: existingError } = await supabase
          .from("knowledge_library_resources")
          .select("id")
          .eq("content_fingerprint", fingerprint)
          .maybeSingle();

        if (existingError) {
          throw new Error("Could not check for an existing resource.");
        }

        if (existing) {
          skipped++;
          continue;
        }

        const resource = await generateResource(
          concept,
          openAiKey,
          model,
        );

        // A failed privacy screen excludes the resource. A passing screen
        // is not proof of privacy or permission.
        if (
          containsPotentialPersonalData(
            `${resource.title}\n${resource.summary}\n${resource.content_markdown}`,
          )
        ) {
          skipped++;
          failures.push("A generated resource was excluded by a privacy screen.");
          continue;
        }

        const slug = makeSlug(resource.title, fingerprint);

        const { error: insertError } = await supabase
          .from("knowledge_library_resources")
          .insert({
            title: resource.title,
            slug,
            summary: resource.summary,
            content_markdown: resource.content_markdown,
            resource_type: "nursing_notes",
            concepts: [concept],
            content_fingerprint: fingerprint,
            generation_provider: "OpenAI",
            generation_model: model,
            privacy_check_status: "pending",
            source_check_status: "pending",
            quality_check_status: "pending",
            publication_status: "draft",
          });

        if (insertError) {
          if (insertError.code === "23505") {
            skipped++;
            continue;
          }

          throw new Error("Could not save the generated resource.");
        }

        generated++;
      } catch (error) {
        skipped++;
        failures.push(
          error instanceof Error
            ? error.message
            : "A concept could not be processed.",
        );
      }
    }

    return jsonResponse(200, {
      message: "Resource generation run completed.",
      generated,
      skipped,
      failures,
      publication: "All generated resources remain unpublished.",
    });
  } catch (error) {
    console.error(
      error instanceof Error ? error.message : "Resource generation failed.",
    );

    return jsonResponse(500, {
      error: "The resource generation run could not be completed.",
    });
  }
});
