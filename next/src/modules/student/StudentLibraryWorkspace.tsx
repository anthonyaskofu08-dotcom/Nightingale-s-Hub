import { useEffect, useMemo, useState } from 'react';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import {
  listApprovedLearningResources,
  listSavedLearningResourceIds,
  saveLearningResource,
  unsaveLearningResource,
  type ApprovedLearningResource,
} from '../../services/supabase/studentLibrary';
import { recordResourceOpened } from '../../services/supabase/learningActivity';
import type { ScreenId } from '../../data/models';
import { requireSupabase } from '../../services/supabase/client';
import { getInstitutionTeachingMaterialUrl, listInstitutionTeachingMaterials, type InstitutionTeachingMaterial } from '../../services/supabase/institutionTeachingMaterials';

function cataloguePathLabel(path: Record<string, unknown>): string {
  return Object.entries(path)
    .filter((entry): entry is [string, string] => typeof entry[1] === 'string' && Boolean(entry[1].trim()))
    .map(([, value]) => value.trim())
    .join(' / ');
}

export default function StudentLibraryWorkspace({ screen, requireSubscription = false, onSubscribe }: { screen: Extract<ScreenId, 'catalogue' | 'saved'>; requireSubscription?: boolean; onSubscribe?: () => void }) {
  const [resources, setResources] = useState<ApprovedLearningResource[]>([]);
  const [institutionMaterials, setInstitutionMaterials] = useState<InstitutionTeachingMaterial[]>([]);
  const [openingInstitutionMaterialId, setOpeningInstitutionMaterialId] = useState('');
  const [savedIds, setSavedIds] = useState<string[]>([]);
  const [selected, setSelected] = useState<ApprovedLearningResource | null>(null);
  const [search, setSearch] = useState('');
  const [subjectFilter, setSubjectFilter] = useState('');
  const [levelFilter, setLevelFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState('');
  const [conceptFilter, setConceptFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const [subscriptionActive, setSubscriptionActive] = useState(!requireSubscription);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    async function load() {
      try {
        let entitled = !requireSubscription;
        if (requireSubscription) {
          const client = requireSupabase();
          const { data: auth, error: authError } = await client.auth.getUser();
          if (authError) throw authError;
          if (!auth.user) throw new Error('Sign in to check your Library access.');
          const { data: subscriptions, error: subscriptionError } = await client
            .from('student_platform_subscriptions')
            .select('id,starts_at,ends_at')
            .eq('student_id', auth.user.id)
            .eq('status', 'active');
          if (subscriptionError) throw subscriptionError;
          const now = Date.now();
          entitled = (subscriptions ?? []).some((item) =>
            (!item.starts_at || new Date(item.starts_at).getTime() <= now) &&
            (!item.ends_at || new Date(item.ends_at).getTime() > now)
          );
        }
        if (!active) return;
        setSubscriptionActive(entitled);
        // Load the central Library first. Optional account-specific and
        // institution materials must never prevent published central resources
        // from appearing when their separate queries fail.
        const items = entitled ? await listApprovedLearningResources() : [];
        if (!active) return;
        setResources(items);

        const [savedResult, institutionResult] = await Promise.allSettled([
          entitled ? listSavedLearningResourceIds() : Promise.resolve([]),
          listInstitutionTeachingMaterials(),
        ]);
        if (!active) return;

        if (savedResult.status === 'fulfilled') {
          setSavedIds(savedResult.value);
        } else {
          console.error('Could not load saved Library resources:', savedResult.reason);
          setError('Published resources are available, but your saved-resource list could not be loaded.');
        }

        if (institutionResult.status === 'fulfilled') {
          setInstitutionMaterials(institutionResult.value);
        } else {
          console.error('Could not load institution teaching materials:', institutionResult.reason);
          setError((current) => current
            ? current
            : 'Published Library resources are available. Institution teaching materials could not be loaded.');
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Learning resources could not be loaded.');
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [requireSubscription]);

  const visible = useMemo(() => {
    const source = screen === 'saved' ? resources.filter((item) => savedIds.includes(item.id)) : resources;
    const term = search.trim().toLocaleLowerCase();
    return source.filter((item) => {
      const path = Object.values(item.catalogue_path ?? {}).filter((value): value is string => typeof value === 'string' && Boolean(value.trim()));
      const searchable = [item.title, item.summary, item.subject ?? '', item.programme_level ?? '', item.resource_type, ...path, ...item.concepts].join(' ').toLocaleLowerCase();
      return (!term || searchable.includes(term))
        && (!subjectFilter || item.subject === subjectFilter)
        && (!levelFilter || item.programme_level === levelFilter)
        && (!typeFilter || item.resource_type === typeFilter)
        && (!conceptFilter || item.concepts.includes(conceptFilter));
    });
  }, [resources, savedIds, screen, search, subjectFilter, levelFilter, typeFilter, conceptFilter]);
  const subjects = [...new Set(resources.map((item) => item.subject).filter((value): value is string => Boolean(value)))].sort();
  const levels = [...new Set(resources.map((item) => item.programme_level).filter((value): value is string => Boolean(value)))].sort();
  const types = [...new Set(resources.map((item) => item.resource_type))].sort();
  const concepts = [...new Set(resources.flatMap((item) => item.concepts))].sort();
  const hasFilters = Boolean(search || subjectFilter || levelFilter || typeFilter || conceptFilter);

  async function toggleSaved(resource: ApprovedLearningResource) {
    setBusyId(resource.id);
    setError('');
    const isSaved = savedIds.includes(resource.id);
    try {
      if (isSaved) await unsaveLearningResource(resource.id);
      else await saveLearningResource(resource.id);
      setSavedIds((current) => isSaved ? current.filter((id) => id !== resource.id) : [...current, resource.id]);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Saved resources could not be updated.');
    } finally {
      setBusyId('');
    }
  }

  async function openResource(resource: ApprovedLearningResource) {
    setSelected(resource);
    try { await recordResourceOpened(resource.id); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The resource was opened, but the activity record could not be saved.'); }
  }

  async function openInstitutionMaterial(material: InstitutionTeachingMaterial) {
    setOpeningInstitutionMaterialId(material.id);
    setError('');
    try {
      const url = await getInstitutionTeachingMaterialUrl(material);
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.target = '_blank';
      anchor.rel = 'noopener noreferrer';
      anchor.click();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'The institution teaching material could not be opened.');
    } finally {
      setOpeningInstitutionMaterialId('');
    }
  }

  if (selected) {
    return <div className="module-workspace">
      <Button variant="secondary" onClick={() => setSelected(null)}>Back to resources</Button>
      <Eyebrow>{selected.subject || selected.resource_type.replaceAll('_', ' ')}</Eyebrow>
      <h1>{selected.title}</h1>
      {cataloguePathLabel(selected.catalogue_path)&&<p className="muted">Catalogue path: {cataloguePathLabel(selected.catalogue_path)}</p>}
      <p className="muted">{selected.summary}</p>
      <Card><div style={{ whiteSpace: 'pre-wrap', lineHeight: 1.75 }}>{selected.content_markdown}</div></Card>
      <Button disabled={busyId === selected.id} onClick={() => void toggleSaved(selected)}>
        {busyId === selected.id ? 'Saving…' : savedIds.includes(selected.id) ? 'Remove from saved resources' : 'Save resource'}
      </Button>
    </div>;
  }

  return <div className="module-workspace">
    <Eyebrow>{screen === 'saved' ? 'YOUR LEARNING LIBRARY' : 'APPROVED LEARNING MATERIALS'}</Eyebrow>
    <h1>{screen === 'saved' ? 'Saved Resources' : 'Library'}</h1>
    <p className="muted">Browse published resources by subject, programme level, resource type or learning concept. Your saved items are private to your account.</p>
    {screen === 'catalogue' && institutionMaterials.length > 0 && (
      <section className="workspace-stack">
        <div className="workspace-section-head">
          <Eyebrow>YOUR INSTITUTION</Eyebrow>
          <h2>Teaching materials</h2>
          <p className="muted">Resources published by your lecturers for your institution.</p>
        </div>
        <div className="grid two">
          {institutionMaterials.filter((item) => !search.trim() || [item.title,item.description,item.category,item.programme ?? '',item.unit ?? '',item.topic ?? ''].join(' ').toLowerCase().includes(search.trim().toLowerCase())).map((material) => (
            <Card key={material.id}>
              <Eyebrow>{material.category}</Eyebrow>
              <h2>{material.title}</h2>
              {material.description && <p className="muted">{material.description}</p>}
              <p className="muted">{[material.programme,material.unit,material.topic,material.file_name].filter(Boolean).join(' · ')}</p>
              <Button variant="primary" disabled={openingInstitutionMaterialId === material.id} onClick={() => void openInstitutionMaterial(material)}>
                {openingInstitutionMaterialId === material.id ? 'Opening…' : 'Open teaching material'}
              </Button>
            </Card>
          ))}
        </div>
      </section>
    )}
    {requireSubscription && !subscriptionActive && (
      <Card>
        <Eyebrow>LECTURER LIBRARY ACCESS</Eyebrow>
        <h2>Subscription required</h2>
        <p className="muted">Independent access to Nightingale's central learning notes is available through a paid platform subscription. Institution teaching materials remain available above when your school has published them for you.</p>
        <Button variant="primary" onClick={onSubscribe}>View subscription plans</Button>
      </Card>
    )}
    {(!requireSubscription || subscriptionActive) && (
      <>
    <label className="field-label" htmlFor="learning-library-search">Search learning resources</label>
    <input id="learning-library-search" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search title, subject, level or topic" />
    <div className="grid two" aria-label="Catalogue filters">
      <label className="field-label">Subject<select value={subjectFilter} onChange={(event) => setSubjectFilter(event.target.value)}><option value="">All subjects</option>{subjects.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field-label">Programme level<select value={levelFilter} onChange={(event) => setLevelFilter(event.target.value)}><option value="">All levels</option>{levels.map((value) => <option key={value}>{value}</option>)}</select></label>
      <label className="field-label">Resource type<select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}><option value="">All resource types</option>{types.map((value) => <option key={value} value={value}>{value.replaceAll('_', ' ')}</option>)}</select></label>
      <label className="field-label">Learning concept<select value={conceptFilter} onChange={(event) => setConceptFilter(event.target.value)}><option value="">All concepts</option>{concepts.map((value) => <option key={value}>{value}</option>)}</select></label>
    </div>
    {hasFilters&&<Button variant="secondary" onClick={()=>{setSearch('');setSubjectFilter('');setLevelFilter('');setTypeFilter('');setConceptFilter('');}}>Clear catalogue filters</Button>}
    {error && <div className="identity-error" role="alert">{error}</div>}
    {loading ? <Card><p role="status">Loading approved learning resources…</p></Card> : visible.length === 0 ?
      <EmptyState title={screen === 'saved' ? 'No saved resources' : 'No published resources available'}>
        {screen === 'saved' ? 'Save an approved learning resource to find it here.' : 'Approved educational resources will appear here after publication.'}
      </EmptyState> :
      <div className="grid two">{visible.map((resource) => <Card key={resource.id}>
        <Eyebrow>{[resource.subject, resource.programme_level, cataloguePathLabel(resource.catalogue_path)].filter(Boolean).join(' · ') || resource.resource_type.replaceAll('_', ' ')}</Eyebrow>
        <h2>{resource.title}</h2>
        <p className="muted">{resource.summary}</p>
        <div className="button-row">
          <Button variant="primary" onClick={() => void openResource(resource)}>Read resource</Button>
          <Button disabled={busyId === resource.id} onClick={() => void toggleSaved(resource)}>
            {busyId === resource.id ? 'Saving…' : savedIds.includes(resource.id) ? 'Remove saved' : 'Save resource'}
          </Button>
        </div>
      </Card>)}</div>}
      </>
    )}
  </div>;
}
