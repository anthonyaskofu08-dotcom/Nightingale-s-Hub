
-- Nightingale's Hub
-- Automatic Knowledge Engine reuse permissions
-- Original uploaded files remain private.

ALTER TABLE public.student_materials
  ADD COLUMN IF NOT EXISTS knowledge_reuse_consent BOOLEAN
    NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS knowledge_reuse_consent_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS knowledge_reuse_consent_version TEXT,
  ADD COLUMN IF NOT EXISTS knowledge_reuse_scope TEXT
    NOT NULL DEFAULT 'private_only';

-- Only explicitly consented materials may enter the reusable
-- educational knowledge pipeline.
ALTER TABLE public.student_materials
  ADD CONSTRAINT student_materials_reuse_consent_consistency
  CHECK (
    (
      knowledge_reuse_consent = FALSE
      AND knowledge_reuse_consent_at IS NULL
      AND knowledge_reuse_consent_version IS NULL
    )
    OR
    (
      knowledge_reuse_consent = TRUE
      AND knowledge_reuse_consent_at IS NOT NULL
      AND knowledge_reuse_consent_version IS NOT NULL
      AND length(trim(knowledge_reuse_consent_version)) > 0
    )
  );

ALTER TABLE public.student_materials
  ADD CONSTRAINT student_materials_reuse_scope_valid
  CHECK (
    knowledge_reuse_scope IN (
      'private_only',
      'internal_concept_learning',
      'independent_educational_generation'
    )
  );

COMMENT ON COLUMN public.student_materials.knowledge_reuse_consent IS
  'Whether the uploader explicitly consented to permitted internal knowledge reuse.';

COMMENT ON COLUMN public.student_materials.knowledge_reuse_consent_at IS
  'Timestamp at which the uploader gave the one-time knowledge reuse consent.';

COMMENT ON COLUMN public.student_materials.knowledge_reuse_consent_version IS
  'Version of the consent wording accepted by the uploader.';

COMMENT ON COLUMN public.student_materials.knowledge_reuse_scope IS
  'Permitted processing scope. Defaults to private_only.';
