CREATE TABLE IF NOT EXISTS public.student_learning_responses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),

  material_id UUID NOT NULL
    REFERENCES public.student_materials(id)
    ON DELETE CASCADE,

  owner_id UUID NOT NULL
    REFERENCES auth.users(id)
    ON DELETE CASCADE,

  response_type TEXT NOT NULL
    CHECK (response_type IN ('simplified_notes', 'questions')),

  title TEXT NOT NULL,

  content JSONB NOT NULL
    DEFAULT '{}'::jsonb,

  status TEXT NOT NULL DEFAULT 'completed'
    CHECK (status IN ('processing', 'completed', 'failed')),

  model_name TEXT,

  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_student_learning_responses_owner
  ON public.student_learning_responses(owner_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_student_learning_responses_material
  ON public.student_learning_responses(material_id, created_at DESC);

ALTER TABLE public.student_learning_responses
  ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "Students can view their own learning responses"
  ON public.student_learning_responses;

CREATE POLICY "Students can view their own learning responses"
  ON public.student_learning_responses
  FOR SELECT
  TO authenticated
  USING (
    owner_id = auth.uid()
    AND EXISTS (
      SELECT 1
      FROM public.student_materials material
      WHERE material.id = student_learning_responses.material_id
        AND material.owner_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS "Students can delete their own learning responses"
  ON public.student_learning_responses;

CREATE POLICY "Students can delete their own learning responses"
  ON public.student_learning_responses
  FOR DELETE
  TO authenticated
  USING (owner_id = auth.uid());

REVOKE ALL ON public.student_learning_responses FROM anon;
REVOKE ALL ON public.student_learning_responses FROM authenticated;

GRANT SELECT, DELETE
  ON public.student_learning_responses
  TO authenticated;

GRANT ALL
  ON public.student_learning_responses
  TO service_role;
