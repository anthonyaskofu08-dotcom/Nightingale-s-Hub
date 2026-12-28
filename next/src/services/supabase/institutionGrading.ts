import { requireSupabase } from './client';

export type InstitutionGradingBand = {
  id: string;
  minimum_percentage: number;
  maximum_percentage: number;
  grade_label: string;
  classification: string;
  outcome: 'pass' | 'fail';
  sort_order: number;
};

export type InstitutionGradingScheme = {
  id: string;
  institution_id: string;
  scheme_name: string;
  programme_id: string | null;
  learning_level_id: string | null;
  version: number;
  rounding_mode: 'whole_number' | 'one_decimal' | 'two_decimals';
  effective_from: string;
  supersedes_id: string | null;
  created_at: string;
  institution_grading_bands: InstitutionGradingBand[];
};

export async function loadInstitutionGradingSettings(institutionId: string) {
  const { data, error } = await requireSupabase().from('institution_grading_schemes')
    .select('id,institution_id,scheme_name,programme_id,learning_level_id,version,rounding_mode,effective_from,supersedes_id,created_at,institution_grading_bands(id,minimum_percentage,maximum_percentage,grade_label,classification,outcome,sort_order)')
    .eq('institution_id', institutionId)
    .order('version', { ascending: false });
  if (error) throw error;
  return { schemes: (data ?? []) as unknown as InstitutionGradingScheme[] };
}

export async function saveInstitutionGradingScheme(input: {
  institutionId: string;
  schemeName: string;
  roundingMode: InstitutionGradingScheme['rounding_mode'];
  effectiveFrom: string;
  bands: Omit<InstitutionGradingBand, 'id'>[];
}) {
  const { data, error } = await requireSupabase().rpc('save_institution_grading_scheme', {
    p_institution_id: input.institutionId,
    p_scheme_name: input.schemeName,
    p_programme_id: null,
    p_learning_level_id: null,
    p_rounding_mode: input.roundingMode,
    p_effective_from: input.effectiveFrom,
    p_rules: input.bands,
  });
  if (error) throw error;
  return data as string;
}
