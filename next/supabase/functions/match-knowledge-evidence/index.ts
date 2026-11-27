
import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
  },
});

const MAX_CONCEPTS = 5;
const MAX_RESULTS_PER_PROVIDER = 5;

type Concept = {
  id: string;
  concept: string;
  adoption_status: string;
};

type EvidenceRecord = {
  source_title: string;
  source_url: string;
  doi: string | null;
  publisher: string | null;
  authors: string[];
  source_type: string;
  authority_level: number;
  publication_date: string | null;
  evidence_summary: string | null;
  source_fingerprint: string;
};

function jsonResponse(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

function cleanText(value: unknown, maxLength = 600): string {
  if (typeof value !== "string") return "";

  return value
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#39;/gi, "'")
    .replace(/&quot;/gi, '"')
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maxLength);
}

function safeDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;

  const match = value.match(/\b(19|20)\d{2}\b/);

  if (!match) return null;

  const year = match[0];
  const monthMatch = value.match(/\b(0?[1-9]|1[0-2])\b/);
  const dayMatch = value.match(/\b(0?[1-9]|[12]\d|3[01])\b/);

  const month = monthMatch
    ? monthMatch[0].padStart(2, "0")
    : "01";

  const day = dayMatch
    ? dayMatch[0].padStart(2, "0")
    : "01";

  const result = `${year}-${month}-${day}`;

  return Number.isNaN(Date.parse(result)) ? `${year}-01-01` : result;
}

async function fingerprint(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

async function fetchJson(url: string, headers: HeadersInit = {}) {
  const response = await fetch(url, {
    headers,
    signal: AbortSignal.timeout(12000),
  });

  if (!response.ok) {
    throw new Error(`External source returned HTTP ${response.status}`);
  }

  return await response.json();
}

function classifyCrossrefType(type: string): string {
  const normalized = type.toLowerCase();

  if (normalized.includes("book")) return "textbook";
  if (normalized.includes("journal-article")) return "research_article";
  if (normalized.includes("proceedings")) return "research_article";
  if (normalized.includes("report")) return "other";

  return "other";
}

async function searchPubMed(
  concept: string,
): Promise<EvidenceRecord[]> {
  const query = encodeURIComponent(concept);

  const searchUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esearch.fcgi` +
    `?db=pubmed&term=${query}&retmode=json&retmax=${MAX_RESULTS_PER_PROVIDER}&sort=relevance`;

  const searchData = await fetchJson(searchUrl);
  const ids: string[] = searchData?.esearchresult?.idlist ?? [];

  if (!ids.length) return [];

  const summaryUrl =
    `https://eutils.ncbi.nlm.nih.gov/entrez/eutils/esummary.fcgi` +
    `?db=pubmed&id=${ids.join(",")}&retmode=json`;

  const summaryData = await fetchJson(summaryUrl);

  const results: EvidenceRecord[] = [];

  for (const id of ids) {
    const item = summaryData?.result?.[id];

    if (!item) continue;

    const title = cleanText(item.title, 500);
    if (!title) continue;

    const authors = (item.authors ?? [])
      .slice(0, 10)
      .map((author: any) => cleanText(author.name, 120))
      .filter(Boolean);

    const journal = cleanText(item.fulljournalname, 200);
    const publicationDate = safeDate(item.pubdate);

    const sourceUrl = `https://pubmed.ncbi.nlm.nih.gov/${id}/`;

    const sourceFingerprint = await fingerprint(`pubmed:${id}`);

    results.push({
      source_title: title,
      source_url: sourceUrl,
      doi: null,
      publisher: journal || "PubMed indexed publication",
      authors,
      source_type: "research_article",
      authority_level: 3,
      publication_date: publicationDate,
      evidence_summary:
        "Bibliographic record indexed in PubMed. " +
        "The record is a discovery reference and does not independently establish clinical correctness.",
      source_fingerprint: sourceFingerprint,
    });
  }

  return results;
}

async function searchCrossref(
  concept: string,
): Promise<EvidenceRecord[]> {
  const query = encodeURIComponent(concept);

  const url =
    `https://api.crossref.org/works` +
    `?query.bibliographic=${query}` +
    `&rows=${MAX_RESULTS_PER_PROVIDER}` +
    `&select=DOI,title,publisher,author,type,published-print,published-online,abstract`;

  const data = await fetchJson(url, {
    "User-Agent": "NightingalesHub/1.0",
  });

  const items: any[] = data?.message?.items ?? [];
  const results: EvidenceRecord[] = [];

  for (const item of items) {
    const title = cleanText(item.title?.[0], 500);
    const doi = cleanText(item.DOI, 200).toLowerCase();

    if (!title || !doi) continue;

    const sourceUrl = `https://doi.org/${doi}`;

    const authors = (item.author ?? [])
      .slice(0, 10)
      .map((author: any) =>
        cleanText(
          [author.given, author.family].filter(Boolean).join(" "),
          120,
        )
      )
      .filter(Boolean);

    const dateParts =
      item["published-print"]?.["date-parts"]?.[0] ??
      item["published-online"]?.["date-parts"]?.[0];

    const publicationDate = dateParts
      ? safeDate(dateParts.join("-"))
      : null;

    const abstract = cleanText(item.abstract, 600);

    results.push({
      source_title: title,
      source_url: sourceUrl,
      doi,
      publisher: cleanText(item.publisher, 200) || null,
      authors,
      source_type: classifyCrossrefType(item.type ?? ""),
      authority_level: 3,
      publication_date: publicationDate,
      evidence_summary: abstract || (
        "Bibliographic record discovered through Crossref. " +
        "An abstract was not available in the returned metadata."
      ),
      source_fingerprint: await fingerprint(`crossref:${doi}`),
    });
  }

  return results;
}

async function saveEvidence(
  concept: Concept,
  evidence: EvidenceRecord[],
) {
  let saved = 0;
  let linked = 0;
  const errors: string[] = [];

  for (const item of evidence) {
    try {
      const { data: stored, error: storeError } = await supabase
        .from("knowledge_engine_evidence")
        .upsert(item, {
          onConflict: "source_fingerprint",
        })
        .select("id")
        .single();

      if (storeError || !stored) {
        errors.push(storeError?.message ?? "Evidence save failed");
        continue;
      }

      saved++;

      const { error: linkError } = await supabase
        .from("knowledge_engine_concept_evidence")
        .upsert(
          {
            concept_id: concept.id,
            evidence_id: stored.id,
            relevance_score: null,
            match_query: concept.concept,
          },
          {
            onConflict: "concept_id,evidence_id",
            ignoreDuplicates: true,
          },
        );

      if (linkError) {
        errors.push(linkError.message);
      } else {
        linked++;
      }
    } catch (error) {
      errors.push(
        error instanceof Error ? error.message : "Unknown save error",
      );
    }
  }

  return { saved, linked, errors };
}

Deno.serve(async (request: Request) => {
  if (request.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (request.method !== "POST") {
    return jsonResponse({ error: "Method not allowed" }, 405);
  }

  const authorization = request.headers.get("Authorization") ?? "";

  if (authorization !== `Bearer ${SERVICE_ROLE_KEY}`) {
    return jsonResponse({ error: "Unauthorized" }, 401);
  }

  try {
    const body = await request.json().catch(() => ({}));

    let concepts: Concept[] = [];

    if (
      Array.isArray(body.concept_ids) &&
      body.concept_ids.length > 0
    ) {
      const ids = body.concept_ids
        .filter((id: unknown) =>
          typeof id === "string" &&
          /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id)
        )
        .slice(0, MAX_CONCEPTS);

      if (!ids.length) {
        return jsonResponse({
          error: "No valid concept IDs supplied",
        }, 400);
      }

      const { data, error } = await supabase
        .from("knowledge_engine_concepts")
        .select("id,concept,adoption_status")
        .in("id", ids);

      if (error) throw error;

      concepts = data ?? [];
    } else {
      const { data, error } = await supabase
        .from("knowledge_engine_concepts")
        .select("id,concept,adoption_status")
        .in("adoption_status", ["candidate", "learning"])
        .order("created_at", { ascending: true })
        .limit(MAX_CONCEPTS);

      if (error) throw error;

      concepts = data ?? [];
    }

    const report = {
      conceptsProcessed: 0,
      evidenceDiscovered: 0,
      evidenceSaved: 0,
      conceptLinksCreated: 0,
      errors: [] as string[],
      results: [] as Array<Record<string, unknown>>,
    };

    for (const concept of concepts) {
      const label = cleanText(concept.concept, 160);

      if (!label) continue;

      report.conceptsProcessed++;

      let pubmedResults: EvidenceRecord[] = [];
      let crossrefResults: EvidenceRecord[] = [];

      try {
        pubmedResults = await searchPubMed(label);
      } catch (error) {
        report.errors.push(
          `PubMed (${label}): ${
            error instanceof Error ? error.message : "Search failed"
          }`,
        );
      }

      try {
        crossrefResults = await searchCrossref(label);
      } catch (error) {
        report.errors.push(
          `Crossref (${label}): ${
            error instanceof Error ? error.message : "Search failed"
          }`,
        );
      }

      const combined = [
        ...pubmedResults,
        ...crossrefResults,
      ];

      const uniqueEvidence = Array.from(
        new Map(
          combined.map((item) => [
            item.source_fingerprint,
            item,
          ]),
        ).values(),
      );

      report.evidenceDiscovered += uniqueEvidence.length;

      const saved = await saveEvidence(concept, uniqueEvidence);

      report.evidenceSaved += saved.saved;
      report.conceptLinksCreated += saved.linked;
      report.errors.push(...saved.errors);

      const { count, error: countError } = await supabase
        .from("knowledge_engine_concept_evidence")
        .select("id", { count: "exact", head: true })
        .eq("concept_id", concept.id);

      if (countError) {
        report.errors.push(countError.message);
      }

      const { error: updateError } = await supabase
        .from("knowledge_engine_concepts")
        .update({
          adoption_status: (count ?? 0) > 0 ? "learning" : "candidate",
          evidence_count: count ?? 0,
          last_compared_at: new Date().toISOString(),
        })
        .eq("id", concept.id);

      if (updateError) {
        report.errors.push(updateError.message);
      }

      report.results.push({
        concept: label,
        pubmedFound: pubmedResults.length,
        crossrefFound: crossrefResults.length,
        evidenceLinked: count ?? 0,
      });
    }

    return jsonResponse({
      success: true,
      message: "Evidence discovery completed.",
      ...report,
      note:
        "Evidence discovery does not establish clinical truth. " +
        "Claims require separate assessment against relevant sources.",
    });
  } catch (error) {
    console.error(
      "Knowledge evidence matcher error:",
      error instanceof Error ? error.message : "Unknown error",
    );

    return jsonResponse({
      success: false,
      error: error instanceof Error ? error.message : "Unexpected error",
    }, 500);
  }
});
