
-- Connect discovered public evidence to extracted nursing concepts.

CREATE TABLE IF NOT EXISTS public.knowledge_engine_concept_evidence (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),

    concept_id uuid NOT NULL
        REFERENCES public.knowledge_engine_concepts(id)
        ON DELETE CASCADE,

    evidence_id uuid NOT NULL
        REFERENCES public.knowledge_engine_evidence(id)
        ON DELETE CASCADE,

    relevance_score numeric(5,4)
        CHECK (relevance_score >= 0 AND relevance_score <= 1),

    match_query text,

    created_at timestamptz NOT NULL DEFAULT now(),

    UNIQUE (concept_id, evidence_id)
);

CREATE INDEX IF NOT EXISTS
    idx_knowledge_concept_evidence_concept
ON public.knowledge_engine_concept_evidence(concept_id);

CREATE INDEX IF NOT EXISTS
    idx_knowledge_concept_evidence_evidence
ON public.knowledge_engine_concept_evidence(evidence_id);

ALTER TABLE public.knowledge_engine_concept_evidence
    ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.knowledge_engine_concept_evidence
    FROM anon, authenticated;

GRANT ALL ON public.knowledge_engine_concept_evidence
    TO service_role;
