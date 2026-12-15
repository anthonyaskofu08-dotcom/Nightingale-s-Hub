
const CONCEPT_TERMS = [
  "activities of daily living",
  "acute kidney injury",
  "adverse drug reaction",
  "airway management",
  "anatomical position",
  "aseptic technique",
  "blood glucose monitoring",
  "blood pressure",
  "cardiac output",
  "cardiopulmonary resuscitation",
  "care planning",
  "clinical assessment",
  "clinical decision making",
  "clinical documentation",
  "clinical reasoning",
  "community health",
  "disease prevention",
  "drug administration",
  "drug interactions",
  "electrolyte balance",
  "emergency nursing",
  "evidence based practice",
  "fluid balance",
  "health assessment",
  "health education",
  "health promotion",
  "infection control",
  "infection prevention",
  "informed consent",
  "intravenous therapy",
  "medication administration",
  "medication safety",
  "mental health nursing",
  "nursing assessment",
  "nursing diagnosis",
  "nursing ethics",
  "nursing intervention",
  "nursing process",
  "nursing research",
  "nutrition assessment",
  "oxygen therapy",
  "patient advocacy",
  "patient assessment",
  "patient centred care",
  "patient safety",
  "pharmacological action",
  "pressure injury prevention",
  "primary health care",
  "professional ethics",
  "public health",
  "respiratory assessment",
  "risk assessment",
  "safe injection",
  "surgical asepsis",
  "therapeutic communication",
  "vital signs",
  "wound care",
];

const BLOCKED_PATTERNS = [
  /\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/i,
  /\b(?:\+?254|0)7\d{8}\b/,
  /\b(?:\+?254|0)1\d{8}\b/,
  /\b(?:patient|client)\s*(?:name|number|id)\s*[:#-]/i,
  /\b(?:national id|passport number|medical record number)\s*[:#-]/i,
  /\b(?:date of birth|dob)\s*[:#-]/i,
  /\b(?:diagnosis|HIV status|patient address)\s*[:#-]/i,
  /\b\d{6,}\b/,
];

export type ConceptCandidate = {
  concept: string;
  conceptHash: string;
};

export function containsBlockedContent(text: string): boolean {
  return BLOCKED_PATTERNS.some((pattern) => pattern.test(text));
}

async function sha256(value: string): Promise<string> {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);

  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

export async function extractConceptCandidates(
  extractedText: string,
  maximum = 30,
): Promise<ConceptCandidate[]> {
  if (!extractedText || containsBlockedContent(extractedText)) {
    return [];
  }

  const normalized = extractedText
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ");

  const matches: string[] = [];

  for (const term of CONCEPT_TERMS) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const pattern = new RegExp(`(^|[^a-z])${escaped}(?=$|[^a-z])`, "i");

    if (pattern.test(normalized)) {
      matches.push(term);
    }
  }

  const candidates: ConceptCandidate[] = [];

  for (const concept of matches.slice(0, Math.max(1, maximum))) {
    candidates.push({
      concept,
      conceptHash: await sha256(concept),
    });
  }

  return candidates;
}
