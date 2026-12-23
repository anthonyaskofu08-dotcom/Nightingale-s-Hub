import { useState } from 'react';
import ResearchConversation from './ResearchConversation';
import '../../styles/module-workspace.css';

export default function StudentResearchWorkspace() {
  const [project, setProject] = useState<import('../../services/supabase/studentResearch').ResearchProject | null>(null);

  return (
    <main className="module-workspace assignment-research-page">
      <ResearchConversation project={project} onProjectCreated={setProject} />
    </main>
  );
}
