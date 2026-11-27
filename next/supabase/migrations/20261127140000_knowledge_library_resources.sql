
-- Nightingale's Hub
-- Central Knowledge Library and automatic publication foundation.
-- No uploader identity or original upload details are stored in
-- the published resource table.

CREATE TABLE IF NOT EXISTS public.knowledge_library_resources (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  title TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE,
  summary TEXT NOT NULL,
  content_markdown TEXT NOT NULL,

  resource_type TEXT NOT NULL DEFAULT 'nursing_notes'
    CHECK (resource_type IN (
      'nursing_notes',
      'revision_guide',
      'clinical_explanation',
      'research_summary',
      'study_guide',
      'clinical_guideline_summary'
    )),

  subject TEXT,
  programme_level TEXT,
  catalogue_path JSONB NOT NULL DEFAULT '{}'::jsonb,

  concepts TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],

  content_fingerprint TEXT NOT NULL UNIQUE,

  generation_provider TEXT,
  generation_model TEXT,

  privacy_check_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (privacy_check_status IN ('pending', 'passed', 'failed')),

  source_check_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (source_check_status IN ('pending', 'passed', 'failed')),

  quality_check_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (quality_check_status IN ('pending', 'passed', 'failed')),

  publication_status TEXT NOT NULL DEFAULT 'draft'
    CHECK (publication_status IN ('draft', 'published', 'withdrawn')),

  publication_block_reason TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  published_at TIMESTAMPTZ,

  CONSTRAINT knowledge_resource_publication_checks
    CHECK (
      publication_status <> 'published'
      OR (
        privacy_check_status = 'passed'
        AND source_check_status = 'passed'
        AND quality_check_status = 'passed'
        AND published_at IS NOT NULL
      )
    )
);

CREATE INDEX IF NOT EXISTS knowledge_library_resources_status_idx
  ON public.knowledge_library_resources (publication_status);

CREATE INDEX IF NOT EXISTS knowledge_library_resources_type_idx
  ON public.knowledge_library_resources (resource_type);

CREATE INDEX IF NOT EXISTS knowledge_library_resources_concepts_idx
  ON public.knowledge_library_resources USING GIN (concepts);


-- Internal source provenance.
-- This table is never available to ordinary library users.
-- Private upload identifiers are stored only here when necessary.

CREATE TABLE IF NOT EXISTS public.knowledge_resource_provenance (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  resource_id UUID NOT NULL
    REFERENCES public.knowledge_library_resources(id)
    ON DELETE CASCADE,

  source_kind TEXT NOT NULL
    CHECK (source_kind IN (
      'open_access',
      'public_domain',
      'open_educational_resource',
      'licensed',
      'independently_authored',
      'private_upload'
    )),

  source_reference TEXT,
  source_title TEXT,
  source_license TEXT,

  permission_status TEXT NOT NULL DEFAULT 'unverified'
    CHECK (permission_status IN (
      'unverified',
      'permitted',
      'restricted',
      'rejected'
    )),

  verification_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (verification_status IN (
      'pending',
      'verified',
      'failed'
    )),

  private_material_id UUID
    REFERENCES public.student_materials(id)
    ON DELETE SET NULL,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS knowledge_resource_provenance_resource_idx
  ON public.knowledge_resource_provenance (resource_id);


-- Protect both tables.
ALTER TABLE public.knowledge_library_resources ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.knowledge_resource_provenance ENABLE ROW LEVEL SECURITY;

-- Authenticated users can read published learning resources only.
DROP POLICY IF EXISTS "Users can read published knowledge resources"
  ON public.knowledge_library_resources;

CREATE POLICY "Users can read published knowledge resources"
  ON public.knowledge_library_resources
  FOR SELECT
  TO authenticated
  USING (publication_status = 'published');

-- No authenticated or anonymous access to private provenance.
REVOKE ALL ON public.knowledge_resource_provenance
  FROM anon, authenticated;

-- No direct user writes to the central generated library.
REVOKE INSERT, UPDATE, DELETE
  ON public.knowledge_library_resources
  FROM anon, authenticated;

GRANT SELECT ON public.knowledge_library_resources TO authenticated;

COMMENT ON TABLE public.knowledge_library_resources IS
  'Central library of independently generated educational resources. Published records contain no uploader identity or original upload references.';

COMMENT ON TABLE public.knowledge_resource_provenance IS
  'Restricted internal provenance and permission records for generated educational resources. Never exposed to ordinary library users.';
