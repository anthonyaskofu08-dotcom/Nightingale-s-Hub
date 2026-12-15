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

export type GradingProgrammeOption = { id: string; name: string };
export type GradingLevelOption = { id: string; name: string; programme_id: string };

export async function loadInstitutionGradingSettings(institutionId: string) {
  const client = requireSupabase();
  const [schemes, programmes, levels] = await Promise.all([
    client.from('institution_grading_schemes')
      .select('id,institution_id,scheme_name,programme_id,learning_level_id,version,rounding_mode,effective_from,supersedes_id,created_at,institution_grading_bands(id,minimum_percentage,maximum_percentage,grade_label,classification,outcome,sort_order)')
      .eq('institution_id', institutionId)
      .order('effective_from', { ascending: false })
      .order('version', { ascending: false }),
    client.from('institution_programme_offerings')
      .select('programme_id,programmes(name)')
      .eq('institution_id', institutionId)
      .eq('status', 'active'),
    client.from('learning_levels')
      .select('id,name,programme_id')
      .eq('active', true)
      .order('sort_order'),
  ]);
  for (const result of [schemes, programmes, levels]) if (result.error) throw result.error;
  const programmeMap = new Map<string, string>();
  for (const row of programmes.data ?? []) {
    const name = Array.isArray(row.programmes) ? row.programmes[0]?.name : (row.programmes as { name?: string } | null)?.name;
    if (name) programmeMap.set(row.programme_id, name);
  }
  const programmeOptions = [...programmeMap].map(([id, name]) => ({ id, name }));
  const programmeIds = new Set(programmeOptions.map((item) => item.id));
  return {
    schemes: (schemes.data ?? []) as unknown as InstitutionGradingScheme[],
    programmes: programmeOptions,
    levels: ((levels.data ?? []) as GradingLevelOption[]).filter((item) => programmeIds.has(item.programme_id)),
  };
}

export async function saveInstitutionGradingScheme(input: {
  institutionId: string;
  schemeName: string;
  programmeId: string | null;
  learningLevelId: string | null;
  roundingMode: InstitutionGradingScheme['rounding_mode'];
  effectiveFrom: string;
  bands: Omit<InstitutionGradingBand, 'id'>[];
}) {
  const { data, error } = await requireSupabase().rpc('save_institution_grading_scheme', {
    p_institution_id: input.institutionId,
    p_scheme_name: input.schemeName,
    p_programme_id: input.programmeId,
    p_learning_level_id: input.learningLevelId,
    p_rounding_mode: input.roundingMode,
    p_effective_from: input.effectiveFrom,
    p_rules: input.bands,
  });
  if (error) throw error;
  return data as string;
}
