
import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const OPENAI_API_KEY = Deno.env.get("OPENAI_API_KEY");
const OPENAI_MODEL =
  Deno.env.get("KNOWLEDGE_ASSESSMENT_MODEL") || "gpt-4o-mini";

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const MAX_CLAIMS = 8;
const MAX_EVIDENCE_PER_CLAIM = 12;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

type AssessmentStatus =
  | "supported"
  | "uncertain"
  | "conflicting"
  | "outdated"
  | "unsafe";

type RiskLevel = "ordinary" | "clinical" | "high_risk";

type EvidenceItem = {
  id: string;
  source_title: string;
  source_url: string;
  doi: string | null;
  publisher: string | null;
  authors: string[] | null;
  source_type: string;
  authority_level: number;
  publication_date: string | null;
  evidence_summary: string | null;
};

type Assessment = {
  status: AssessmentStatus;
  confidence: number;
  risk_level: RiskLevel;
  assessment_summary: string;
  needs_further_evidence: boolean;
};

function respond(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function cleanText(value: unknown, maxLength = 1200): string {
  if (typeof value !== "string") return "";

  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function validAssessment(value: unknown): Assessment {
  const result = value as Record<string, unknown>;

  const statuses: AssessmentStatus[] = [
    "supported",
    "uncertain",
    "conflicting",
    "outdated",
    "unsafe",
  ];

  const risks: RiskLevel[] = [
    "ordinary",
    "clinical",
    "high_risk",
  ];

  const status = statuses.includes(result?.status as AssessmentStatus)
    ? result.status as AssessmentStatus
    : "uncertain";

  const risk = risks.includes(result?.risk_level as RiskLevel)
    ? result.risk_level as RiskLevel
    : "clinical";

  const confidence = Number(result?.confidence);

  return {
    status,
    confidence: Number.isFinite(confidence)
      ? Math.max(0, Math.min(1, confidence))
      : 0.2,
    risk_level: risk,
    assessment_summary: cleanText(
      result?.assessment_summary,
      2000,
    ) || "Insufficient information to complete a reliable assessment.",
    needs_further_evidence:
      status !== "supported" ||
      result?.needs_further_evidence === true,
  };
}

async function assessWithAI(
  claimText: string,
  evidence: EvidenceItem[],
): Promise<Assessment> {
  if (!OPENAI_API_KEY || Deno.env.get("AI_FEATURES_ENABLED") !== "true") {
    return {
      status: "uncertain",
      confidence: 0.1,
      risk_level: "clinical",
      assessment_summary:
        "Evidence references have been collected, but automated semantic " +
        "assessment is not configured. The claim remains available for " +
        "further evidence assessment.",
      needs_further_evidence: true,
    };
  }

  const evidenceForAssessment = evidence.map((item) => ({
    title: cleanText(item.source_title, 400),
    publisher: cleanText(item.publisher, 160),
    source_type: item.source_type,
    authority_level: item.authority_level,
    publication_date: item.publication_date,
    doi: item.doi,
    url: item.source_url,
    available_summary: cleanText(item.evidence_summary, 700),
  }));

  const systemPrompt = `
You are the evidence assessment component of Nightingale's Hub,
a nursing and healthcare education platform.

Assess one educational or clinical claim against the supplied
bibliographic evidence records.

Rules:
1. A publication mentioning a topic does not automatically support a claim.
2. Distinguish direct evidence from contextual references.
3. Consider source type, authority, date and relevance.
4. A short bibliographic summary is not a complete critical appraisal.
5. Never invent findings, guidelines, authors or clinical facts.
6. Do not classify a claim as supported without sufficient evidence.
7. Use conflicting only when credible evidence genuinely disagrees.
8. Use outdated only when evidence reasonably establishes supersession.
9. Use unsafe only when the claim itself recommends potentially harmful practice.
10. A high-risk claim with insufficient evidence should normally be uncertain.
11. This assessment is not a substitute for qualified clinical review.

Return JSON only:
{
  "status": "supported | uncertain | conflicting | outdated | unsafe",
  "confidence": 0.0,
  "risk_level": "ordinary | clinical | high_risk",
  "assessment_summary": "Explanation and limitations",
  "needs_further_evidence": true
}

Use conservative confidence. When evidence is insufficient, choose uncertain.
`;

  const response = await fetch(
    "https://api.openai.com/v1/chat/completions",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${OPENAI_API_KEY}`,
        "Content-Type": "application/json",
      },
      signal: AbortSignal.timeout(45000),
      body: JSON.stringify({
        model: OPENAI_MODEL,
        temperature: 0.1,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: systemPrompt,
          },
          {
            role: "user",
            content: JSON.stringify({
              nursing_claim: claimText,
              evidence_records: evidenceForAssessment,
              instruction:
                "Assess only what these records reasonably establish. " +
                "Do not infer findings from titles alone.",
            }),
          },
        ],
      }),
    },
  );

  if (!response.ok) {
    const errorText = await response.text();

    throw new Error(
      `Assessment provider returned HTTP ${response.status}: ` +
      errorText.slice(0, 300),
    );
  }

  const data = await response.json();
  const content = data?.choices?.[0]?.message?.content;

  if (typeof content !== "string") {
    throw new Error("Assessment provider returned no usable result.");
  }

  return validAssessment(JSON.parse(content));
}

async function getEvidence(
  conceptId: string,
): Promise<EvidenceItem[]> {
  const { data: links, error: linkError } = await supabase
    .from("knowledge_engine_concept_evidence")
    .select("evidence_id")
    .eq("concept_id", conceptId)
    .limit(MAX_EVIDENCE_PER_CLAIM);

  if (linkError) throw linkError;

  const ids = (links ?? [])
    .map((item: { evidence_id: string }) => item.evidence_id)
    .filter((id: string) => typeof id === "string");

  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from("knowledge_engine_evidence")
    .select(
      "id,source_title,source_url,doi,publisher,authors,source_type," +
      "authority_level,publication_date,evidence_summary",
    )
    .in("id", ids);

  if (error) throw error;

  // Supabase's generated database types may not yet include the new
  // evidence tables. Validate the result shape before using it.
  const records = (data ?? []) as unknown as EvidenceItem[];

  return records.filter((item) =>
    typeof item.id === "string" &&
    typeof item.source_title === "string" &&
    typeof item.source_url === "string"
  );
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return respond({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization") ?? "";

  if (
    !SERVICE_ROLE_KEY ||
    authorization !== `Bearer ${SERVICE_ROLE_KEY}`
  ) {
    return respond({ error: "Unauthorized" }, 401);
  }

  try {
    const body = await request.json().catch(() => ({}));

    let query = supabase
      .from("knowledge_engine_claims")
      .select(
        "id,concept_id,claim_text,status,needs_further_evidence",
      )
      .eq("needs_further_evidence", true)
      .limit(MAX_CLAIMS);

    if (
      Array.isArray(body.claim_ids) &&
      body.claim_ids.length > 0
    ) {
      const ids = body.claim_ids
        .filter((id: unknown) =>
          typeof id === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        )
        .slice(0, MAX_CLAIMS);

      if (ids.length === 0) {
        return respond({ error: "No valid claim IDs supplied." }, 400);
      }

      query = supabase
        .from("knowledge_engine_claims")
        .select(
          "id,concept_id,claim_text,status,needs_further_evidence",
        )
        .in("id", ids)
        .limit(MAX_CLAIMS);
    }

    const { data: claims, error: claimError } = await query;

    if (claimError) throw claimError;

    const report = {
      success: true,
      claimsFound: claims?.length ?? 0,
      claimsAssessed: 0,
      evidenceReferencesUsed: 0,
      errors: [] as string[],
      results: [] as Array<Record<string, unknown>>,
    };

    for (const claim of claims ?? []) {
      try {
        const claimText = cleanText(claim.claim_text, 2000);

        if (!claimText || !claim.concept_id) {
          report.errors.push(
            `Claim ${claim.id}: missing claim text or concept link.`,
          );
          continue;
        }

        const evidence = await getEvidence(claim.concept_id);

        const assessment = await assessWithAI(
          claimText,
          evidence,
        );

        const assessmentMethod = OPENAI_API_KEY && Deno.env.get("AI_FEATURES_ENABLED") === "true"
          ? `openai:${OPENAI_MODEL}:evidence_assessment_v1`
          : "evidence_presence_screen_v1";

        const { error: updateError } = await supabase
          .from("knowledge_engine_claims")
          .update({
            status: assessment.status,
            confidence: assessment.confidence,
            risk_level: assessment.risk_level,
            assessment_method: assessmentMethod,
            assessment_summary: assessment.assessment_summary,
            needs_further_evidence:
              assessment.needs_further_evidence,
          })
          .eq("id", claim.id);

        if (updateError) throw updateError;

        report.claimsAssessed++;
        report.evidenceReferencesUsed += evidence.length;

        report.results.push({
          claimId: claim.id,
          status: assessment.status,
          confidence: assessment.confidence,
          riskLevel: assessment.risk_level,
          evidenceCount: evidence.length,
          needsFurtherEvidence:
            assessment.needs_further_evidence,
        });
      } catch (error) {
        report.errors.push(
          `Claim ${claim.id}: ${
            error instanceof Error ? error.message : "Assessment failed"
          }`,
        );
      }
    }

    return respond({
      ...report,
      message: "Claim assessment batch completed.",
      note:
        "Automated assessments are educational evidence triage, " +
        "not definitive clinical validation or permission to use " +
        "a claim in patient care.",
    });
  } catch (error) {
    console.error(
      "Claim assessment error:",
      error instanceof Error ? error.message : "Unknown error",
    );

    return respond({
      success: false,
      error: error instanceof Error
        ? error.message
        : "Unexpected assessment error.",
    }, 500);
  }
});
