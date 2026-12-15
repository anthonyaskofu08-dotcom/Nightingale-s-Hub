import { useEffect, useState } from 'react';
import { listResearchProjects, type ResearchProject } from '../../services/supabase/studentResearch';
import ResearchConversation from './ResearchConversation';
import '../../styles/module-workspace.css';

export default function StudentResearchWorkspace() {
  const [project, setProject] = useState<ResearchProject | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void listResearchProjects()
      .then((items) => {
        if (active) setProject(items[0] ?? null);
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : 'Assignment Research could not be loaded.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, []);

  return (
    <main className="module-workspace assignment-research-page">
      {error && <div className="identity-error" role="alert">{error}</div>}
      {loading ? (
        <p className="muted" role="status">Loading Assignment Research…</p>
      ) : (
        <ResearchConversation project={project} onProjectCreated={setProject} />
      )}
    </main>
  );
}
