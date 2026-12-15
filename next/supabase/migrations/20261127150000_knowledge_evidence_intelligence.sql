
-- Nightingale's Hub
-- Evidence-based, continuously learning Knowledge Engine.
-- Uploaded knowledge is treated as a candidate for learning.
-- It is compared with established evidence rather than discarded
-- simply because it comes from an uploaded educational document.

-- 1. Extend the existing concept repository.

ALTER TABLE public.knowledge_engine_concepts
  ADD COLUMN IF NOT EXISTS adoption_status TEXT
    NOT NULL DEFAULT 'candidate',
  ADD COLUMN IF NOT EXISTS last_compared_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS evidence_count INTEGER
    NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS knowledge_confidence NUMERIC(4,3);

ALTER TABLE public.knowledge_engine_concepts
  DROP CONSTRAINT IF EXISTS knowledge_concepts_adoption_status_check;

ALTER TABLE public.knowledge_engine_concepts
  ADD CONSTRAINT knowledge_concepts_adoption_status_check
  CHECK (
    adoption_status IN (
      'candidate',
      'learning',
      'established',
      'disputed',
      'excluded'
    )
  );

ALTER TABLE public.knowledge_engine_concepts
  DROP CONSTRAINT IF EXISTS knowledge_concepts_confidence_check;

ALTER TABLE public.knowledge_engine_concepts
  ADD CONSTRAINT knowledge_concepts_confidence_check
  CHECK (
    knowledge_confidence IS NULL
    OR knowledge_confidence BETWEEN 0 AND 1
  );


-- 2. Store reference metadata and evidence summaries.
-- Do not store entire copyrighted books, articles or source documents.

CREATE TABLE IF NOT EXISTS public.knowledge_engine_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  source_title TEXT NOT NULL,
  source_url TEXT,
  doi TEXT,
  publisher TEXT,
  authors TEXT,

  source_type TEXT NOT NULL
    CHECK (
      source_type IN (
        'clinical_guideline',
        'systematic_review',
        'research_article',
        'textbook',
        'government_health_source',
        'professional_body',
        'open_educational_resource',
        'other'
      )
    ),

  authority_level SMALLINT
    CHECK (authority_level BETWEEN 1 AND 5),

  publication_date DATE,
  retrieved_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  evidence_summary TEXT NOT NULL DEFAULT '',

  evidence_status TEXT NOT NULL DEFAULT 'active'
    CHECK (
      evidence_status IN (
        'active',
        'outdated',
        'withdrawn',
        'unavailable'
      )
    ),

  source_fingerprint TEXT UNIQUE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS knowledge_engine_evidence_type_idx
  ON public.knowledge_engine_evidence(source_type);

CREATE INDEX IF NOT EXISTS knowledge_engine_evidence_status_idx
  ON public.knowledge_engine_evidence(evidence_status);

CREATE INDEX IF NOT EXISTS knowledge_engine_evidence_date_idx
  ON public.knowledge_engine_evidence(publication_date DESC);


-- 3. Store individual educational and clinical claims.
-- A claim is assessed independently of the document it came from.

CREATE TABLE IF NOT EXISTS public.knowledge_engine_claims (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  concept_id UUID NOT NULL
    REFERENCES public.knowledge_engine_concepts(id)
    ON DELETE CASCADE,

  claim_text TEXT NOT NULL,

  claim_status TEXT NOT NULL DEFAULT 'uncertain'
    CHECK (
      claim_status IN (
        'supported',
        'uncertain',
        'conflicting',
        'outdated',
        'unsafe'
      )
    ),

  confidence NUMERIC(4,3)
    CHECK (confidence IS NULL OR confidence BETWEEN 0 AND 1),

  risk_level TEXT NOT NULL DEFAULT 'ordinary'
    CHECK (
      risk_level IN (
        'ordinary',
        'clinical',
        'high_risk'
      )
    ),

  assessment_method TEXT NOT NULL DEFAULT 'pending'
    CHECK (
      assessment_method IN (
        'pending',
        'automated_comparison',
        'multi_source_comparison',
        'updated_evidence_comparison'
      )
    ),

  assessment_summary TEXT NOT NULL DEFAULT '',
  needs_further_evidence BOOLEAN NOT NULL DEFAULT TRUE,

  claim_fingerprint TEXT NOT NULL,

  first_observed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_assessed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (concept_id, claim_fingerprint)
);

CREATE INDEX IF NOT EXISTS knowledge_engine_claims_concept_idx
  ON public.knowledge_engine_claims(concept_id);

CREATE INDEX IF NOT EXISTS knowledge_engine_claims_status_idx
  ON public.knowledge_engine_claims(claim_status);

CREATE INDEX IF NOT EXISTS knowledge_engine_claims_risk_idx
  ON public.knowledge_engine_claims(risk_level);


-- 4. Connect claims to their supporting or challenging evidence.

CREATE TABLE IF NOT EXISTS public.knowledge_engine_claim_evidence (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  claim_id UUID NOT NULL
    REFERENCES public.knowledge_engine_claims(id)
    ON DELETE CASCADE,

  evidence_id UUID NOT NULL
    REFERENCES public.knowledge_engine_evidence(id)
    ON DELETE CASCADE,

  relationship TEXT NOT NULL
    CHECK (
      relationship IN (
        'supports',
        'challenges',
        'contextualises',
        'supersedes'
      )
    ),

  relevance_summary TEXT NOT NULL DEFAULT '',

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

  UNIQUE (claim_id, evidence_id, relationship)
);

CREATE INDEX IF NOT EXISTS knowledge_engine_claim_evidence_claim_idx
  ON public.knowledge_engine_claim_evidence(claim_id);

CREATE INDEX IF NOT EXISTS knowledge_engine_claim_evidence_source_idx
  ON public.knowledge_engine_claim_evidence(evidence_id);


-- 5. Keep these internal intelligence tables private.
-- Ordinary students and lecturers access learning resources,
-- not internal source, claim or uploader-provenance records.

ALTER TABLE public.knowledge_engine_evidence
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_engine_claims
  ENABLE ROW LEVEL SECURITY;

ALTER TABLE public.knowledge_engine_claim_evidence
  ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.knowledge_engine_evidence
  FROM anon, authenticated;

REVOKE ALL ON public.knowledge_engine_claims
  FROM anon, authenticated;

REVOKE ALL ON public.knowledge_engine_claim_evidence
  FROM anon, authenticated;

GRANT ALL ON public.knowledge_engine_evidence TO service_role;
GRANT ALL ON public.knowledge_engine_claims TO service_role;
GRANT ALL ON public.knowledge_engine_claim_evidence TO service_role;


COMMENT ON TABLE public.knowledge_engine_evidence IS
  'Internal reference metadata and evidence summaries for the continuously learning nursing Knowledge Engine.';

COMMENT ON TABLE public.knowledge_engine_claims IS
  'Individual nursing and clinical claims assessed against available evidence. Conflicting and uncertain claims are retained for further learning.';

COMMENT ON TABLE public.knowledge_engine_claim_evidence IS
  'Relationships between knowledge claims and evidence sources, including supporting and challenging evidence.';

COMMENT ON COLUMN public.knowledge_engine_concepts.adoption_status IS
  'Learning state of an extracted concept. Candidate concepts enter learning automatically; no routine administrator approval is required.';

COMMENT ON COLUMN public.knowledge_engine_claims.claim_status IS
  'Evidence assessment of an individual claim. Uploaded statements are not automatically treated as established clinical facts.';
