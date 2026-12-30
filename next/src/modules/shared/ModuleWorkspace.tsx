
import { useState } from 'react';
import AssignmentWorkspace from './AssignmentWorkspace';
import KnowledgeEngineReviewWorkspace from './KnowledgeEngineWorkspace';
import StudentMaterialsWorkspace from '../student/StudentMaterialsWorkspace';
import StudentLibraryWorkspace from '../student/StudentLibraryWorkspace';
import StudentResearchWorkspace from '../student/StudentResearchWorkspace';
import StudentTutorWorkspace from '../student/StudentTutorWorkspace';
import ExaminationWorkspace from './ExaminationWorkspace';
import NotificationsWorkspace from './NotificationsWorkspace';
import StudentProgressWorkspace from '../student/StudentProgressWorkspace';
import ShortsWorkspace from './ShortsWorkspace';
import ClinicalCaseWorkspace from './ClinicalCaseWorkspace';
import PublicationsWorkspace from './PublicationsWorkspace';
import TimetableWorkspace from './TimetableWorkspace';
import InstitutionHostelsWorkspace from '../institution-admin/InstitutionHostelsWorkspace';
import AnnouncementsWorkspace from './AnnouncementsWorkspace';
import InstitutionFinanceWorkspace from './InstitutionFinanceWorkspace';
import InstitutionCourseFeeSchedules from '../institution-admin/InstitutionCourseFeeSchedules';
import InstitutionStaffReports from '../institution-admin/InstitutionStaffReports';
import InstitutionAcademicResults from '../institution-admin/InstitutionAcademicResults';
import StudentSubscriptionWorkspace from '../student/StudentSubscriptionWorkspace';
import PlatformSubscriptionWorkspace from '../global-admin/PlatformSubscriptionWorkspace';
import InstitutionOperationsWorkspace from '../institution-admin/InstitutionOperationsWorkspace';
import KnowledgeLibraryAdmin from '../global-admin/KnowledgeLibraryAdmin';
import { PlatformAuditWorkspace, PlatformSupportWorkspace } from '../global-admin/PlatformGovernanceWorkspace';
import type { Portal, ScreenId } from '../../data/models';
import { Button, Card, EmptyState, Eyebrow } from '../../components/ui/Primitives';
import '../../styles/module-workspace.css';

type ModuleSpec = {
  title: string;
  area: string;
  summary: string;
  workflow: string[];
  boundary: string;
  next?: { label: string; screen: ScreenId }[];
};

function StudentModule({ screen }: { screen: ScreenId }) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('All');

  const definitions: Partial<Record<ScreenId, {
    title: string;
    area: string;
    description: string;
    sections: { title: string; description: string }[];
  }>> = {
    exams: {
      title: 'Examination Centre',
      area: 'ASSESSMENT AND REVISION',
      description: 'Prepare for examinations, practise questions and review your assessment history.',
      sections: [
        { title: 'Available examinations', description: 'Published examinations assigned to your programme and academic level.' },
        { title: 'Practice assessments', description: 'Practice questions and revision assessments made available to you.' },
        { title: 'My examination history', description: 'Your submitted attempts, marks, feedback and examination records.' },
        { title: 'Revision materials', description: 'Approved revision materials and examination preparation resources.' },
      ],
    },
    'case-studies': {
      title: 'Clinical Case Studies',
      area: 'CLINICAL LEARNING',
      description: 'Develop clinical reasoning through structured nursing scenarios and guided reflection.',
      sections: [
        { title: 'Available case studies', description: 'Reviewed clinical scenarios organised by programme, subject and topic.' },
        { title: 'My case study work', description: 'Your saved assessments, observations and completed case exercises.' },
        { title: 'Clinical reflection', description: 'Organise your learning reflections and identify areas for further study.' },
        { title: 'Completed cases', description: 'Review your completed case studies and learning feedback.' },
      ],
    },
    'ai-tutor': {
      title: 'AI Nursing Tutor',
      area: 'PERSONALISED LEARNING',
      description: 'Get learning support grounded in approved nursing educational resources.',
      sections: [
        { title: 'Ask a learning question', description: 'Explore a nursing topic, concept or academic question.' },
        { title: 'Study explanations', description: 'Review explanations linked to approved learning materials.' },
        { title: 'Study summaries', description: 'Organise key concepts into structured revision summaries.' },
        { title: 'Previous conversations', description: 'Your saved tutor conversations and learning history.' },
      ],
    },
    progress: {
      title: 'Student Progress Centre',
      area: 'ACADEMIC DEVELOPMENT',
      description: 'Review your learning activity, assessment outcomes and academic development.',
      sections: [
        { title: 'Learning progress', description: 'Your completed learning activities and progress by subject.' },
        { title: 'Assessment performance', description: 'Your examination and assessment results.' },
        { title: 'Study goals', description: 'Set personal learning goals and monitor your progress.' },
        { title: 'Learning recommendations', description: 'Identify subjects and topics that need further attention.' },
      ],
    },
    notifications: {
      title: 'Notifications',
      area: 'STUDENT INBOX',
      description: 'Your academic, institutional and account-related updates.',
      sections: [
        { title: 'Academic updates', description: 'Assignments, examinations, results and learning announcements.' },
        { title: 'Institution updates', description: 'Messages and announcements from your institution.' },
        { title: 'Account updates', description: 'Important information about your account and access.' },
        { title: 'Saved notifications', description: 'Notifications you choose to keep for later.' },
      ],
    },
    subscription: {
      title: 'Subscription and Access',
      area: 'ACCOUNT AND MEMBERSHIP',
      description: 'Review your learning access, subscription and account entitlements.',
      sections: [
        { title: 'My current access', description: 'The learning services and resources available to your account.' },
        { title: 'Available plans', description: 'Approved subscription options and included services.' },
        { title: 'Payment history', description: 'Your verified payments, receipts and subscription records.' },
        { title: 'Billing support', description: 'Get assistance with access and billing enquiries.' },
      ],
    },
    publications: {
      title: 'Nightingale Publications',
      area: 'ACADEMIC READING',
      description: 'Explore approved educational publications and research materials.',
      sections: [
        { title: 'Books and textbooks', description: 'Approved nursing and healthcare books.' },
        { title: 'Research and journals', description: 'Academic articles, journals and research papers.' },
        { title: 'Featured publications', description: 'Selected publications made available by Nightingale.' },
        { title: 'My reading list', description: 'Publications saved for your academic reading.' },
      ],
    },
    shorts: {
      title: 'Nightingale Shorts',
      area: 'SHORT-FORM LEARNING',
      description: 'Learn through concise educational videos and short-form learning materials.',
      sections: [
        { title: 'Recently published', description: 'Newly approved educational clips.' },
        { title: 'Browse by subject', description: 'Find short learning materials by academic subject.' },
        { title: 'My saved clips', description: 'Your bookmarked educational videos.' },
        { title: 'Continue watching', description: 'Return to learning clips you have previously opened.' },
      ],
    },
  };

  const module = definitions[screen];

  if (!module) return null;

  const visibleSections = module.sections.filter((section) =>
    `${section.title} ${section.description}`.toLowerCase().includes(search.toLowerCase())
  );

  return (
    <>
      <Eyebrow>{module.area}</Eyebrow>
      <h1>{module.title}</h1>
      <p className="muted">{module.description}</p>

      {screen === 'exams' && (
        <Card>
          <Eyebrow>EXAMINATION ACCESS</Eyebrow>
          <h2>Find an examination</h2>
          <p className="muted">Search examinations made available to your academic programme.</p>
          <input className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search examinations..." />
        </Card>
      )}

      {screen === 'case-studies' && (
        <Card>
          <Eyebrow>CLINICAL CASE LIBRARY</Eyebrow>
          <h2>Explore clinical learning</h2>
          <p className="muted">Find reviewed scenarios and learning exercises.</p>
          <input className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search case studies..." />
        </Card>
      )}

      {(screen === 'publications' || screen === 'shorts') && (
        <Card>
          <Eyebrow>{screen === 'publications' ? 'PUBLICATION LIBRARY' : 'EDUCATIONAL MEDIA'}</Eyebrow>
          <h2>{screen === 'publications' ? 'Browse publications' : 'Discover learning clips'}</h2>
          <label className="field-label" htmlFor="student-category">Category</label>
          <select id="student-category" className="field-input" value={category} onChange={(event) => setCategory(event.target.value)}>
            <option>All</option>
            {screen === 'publications' ? (
              <>
                <option>Books</option>
                <option>Journals</option>
                <option>Research papers</option>
                <option>Articles</option>
              </>
            ) : (
              <>
                <option>Fundamentals of Nursing</option>
                <option>Medical-Surgical Nursing</option>
                <option>Pharmacology</option>
                <option>Anatomy and Physiology</option>
                <option>Clinical Skills</option>
              </>
            )}
          </select>
          <label className="field-label" htmlFor="student-content-search">Search</label>
          <input id="student-content-search" className="field-input" type="search" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search content..." />
          <p className="muted">Selected category: {category}</p>
        </Card>
      )}


      <div className="section-heading">
        <div>
          <Eyebrow>YOUR WORKSPACE</Eyebrow>
          <h2>Explore {module.title}</h2>
        </div>
      </div>

      <div className="grid two">
        {visibleSections.map((section) => (
          <Card key={section.title}>
            <h3>{section.title}</h3>
            <p className="muted">{section.description}</p>
            <EmptyState title="No content available yet">
              Approved content and records will appear here when they are published and assigned to your account.
            </EmptyState>
          </Card>
        ))}
      </div>

      {visibleSections.length === 0 && (
        <EmptyState title="No matching sections">Try another search term.</EmptyState>
      )}
    </>
  );
}

function StudentLibraryHub() {
  const [section, setSection] = useState<'resources' | 'publications' | 'cases' | 'saved'>('resources');
  return (
    <div className="module-workspace">
      <Eyebrow>SHARED ACADEMIC LIBRARY</Eyebrow>
      <p className="muted">Learning resources, books, publications, research and clinical case studies available to your academic pathway.</p>
      <div className="button-row" aria-label="Library sections">
        <Button variant={section === 'resources' ? 'primary' : 'secondary'} onClick={() => setSection('resources')}>Learning resources</Button>
        <Button variant={section === 'publications' ? 'primary' : 'secondary'} onClick={() => setSection('publications')}>Books and publications</Button>
        <Button variant={section === 'cases' ? 'primary' : 'secondary'} onClick={() => setSection('cases')}>Clinical case studies</Button>
        <Button variant={section === 'saved' ? 'primary' : 'secondary'} onClick={() => setSection('saved')}>Saved resources</Button>
      </div>
      {section === 'resources' && <StudentLibraryWorkspace screen="catalogue" />}
      {section === 'publications' && <PublicationsWorkspace canManage={false} />}
      {section === 'cases' && <ClinicalCaseWorkspace canManage={false} />}
      {section === 'saved' && <StudentLibraryWorkspace screen="saved" />}
    </div>
  );
}

function StudentResearchHub() {
  const [section, setSection] = useState<'writing' | 'ai'>('writing');
  return (
    <div className="module-workspace">
      <Eyebrow>ASSIGNMENT RESEARCH</Eyebrow>
      <div className="button-row" aria-label="Assignment research sections">
        <Button variant={section === 'writing' ? 'primary' : 'secondary'} onClick={() => setSection('writing')}>Research and writing</Button>
        <Button variant={section === 'ai' ? 'primary' : 'secondary'} onClick={() => setSection('ai')}>AI nursing research support</Button>
      </div>
      {section === 'writing' ? <StudentResearchWorkspace /> : <StudentTutorWorkspace />}
    </div>
  );
}

function StudentExaminationHub() {
  const [section, setSection] = useState<'assessments' | 'assignments'>('assessments');
  return (
    <div className="module-workspace">
      <Eyebrow>ASSESSMENTS AND COURSEWORK</Eyebrow>
      <div className="button-row" aria-label="Examination centre sections">
        <Button variant={section === 'assessments' ? 'primary' : 'secondary'} onClick={() => setSection('assessments')}>Examinations and CATs</Button>
        <Button variant={section === 'assignments' ? 'primary' : 'secondary'} onClick={() => setSection('assignments')}>Assignments</Button>
      </div>
      {section === 'assessments' ? <ExaminationWorkspace role="student" /> : <AssignmentWorkspace role="student" />}
    </div>
  );
}

function KnowledgeEngineWorkspace({
  onNavigate,
}: {
  onNavigate: (screen: ScreenId) => void;
}) {
  void onNavigate;
  return <KnowledgeEngineReviewWorkspace />;
}

const modules: Partial<Record<ScreenId, ModuleSpec>> = {
  materials: {
    title: 'My Study Materials',
    area: 'PERSONAL LEARNING LIBRARY',
    summary: 'Upload, organise and privately access your learning materials and the study responses generated from them.',
    workflow: [
      'Upload your study materials',
      'Choose simplified notes or generated questions',
      'Review your private learning responses',
      'Return to your saved materials whenever you need them',
    ],
    boundary: 'Your uploaded materials and personal learning responses are private to your account.',
  },
  research: {
    title: 'Assignment Research Centre',
    area: 'ACADEMIC SUPPORT',
    summary: 'Organise assignment instructions, research questions, outlines and citations in a private student workspace.',
    workflow: ['Add assignment instructions and due date', 'Break the brief into research tasks', 'Collect approved sources and verify citations', 'Save an outline and track revision progress'],
    boundary: 'Document extraction, source retrieval, citation checking and saved assignment records require reviewed services.',
  },
  exams: {
    title: 'Examination Centre',
    area: 'STUDENT LEARNING',
    summary: 'Prepare for assessments, practise against approved question banks and review your own attempt history.',
    workflow: ['Choose programme, subject and topic', 'Review attempt rules and timing', 'Complete an assessment', 'Review results and feedback'],
    boundary: 'Examination delivery and marking data are not connected yet.',
  },
  'case-studies': {
    title: 'Clinical Case Studies',
    area: 'CLINICAL LEARNING',
    summary: 'Practise structured nursing assessment and clinical reasoning using reviewed educational scenarios.',
    workflow: ['Read the patient presentation', 'Record assessment findings', 'Consider nursing priorities', 'Review expert feedback'],
    boundary: 'Clinical scenarios require qualified review and are educational, not patient-specific medical advice.',
  },
  'ai-tutor': {
    title: 'AI Nursing Tutor',
    area: 'ACADEMIC SUPPORT',
    summary: 'A source-aware learning assistant for nursing explanations and study support.',
    workflow: ['Enter a learning question', 'Retrieve authorised learning materials', 'Present an explanation with references', 'Allow feedback on response quality'],
    boundary: 'The AI provider and source-grounding service are not connected yet.',
  },
  progress: {
    title: 'Student Progress Centre',
    area: 'STUDENT LEARNING',
    summary: 'Review learning activity, academic results and personal study goals.',
    workflow: ['Review completed learning activities', 'Compare assessment outcomes', 'Identify topics for practice', 'Set study goals'],
    boundary: 'Progress records will be calculated from real learning and assessment activity.',
  },
  notifications: {
    title: 'Notifications',
    area: 'ACCOUNT WORKSPACE',
    summary: 'A central inbox for account, institutional and learning updates.',
    workflow: ['Review notifications', 'Open related authorised pages', 'Mark items read', 'Manage notification preferences'],
    boundary: 'Notification persistence and delivery are not connected yet.',
  },
  subscription: {
    title: 'Subscription and Access',
    area: 'ACCOUNT WORKSPACE',
    summary: 'Review account access, entitlements and payment history.',
    workflow: ['Review available access', 'Compare approved plans', 'Review verified payments', 'Request billing support'],
    boundary: 'Payment and entitlement services are not connected. No payment details are collected here.',
  },
  publications: {
    title: 'Nightingale Publications',
    area: 'READ AND RESEARCH',
    summary: 'Browse approved books, journals, research papers and articles.',
    workflow: ['Browse publication categories', 'Check attribution and access rights', 'Open permitted publications', 'Report corrections'],
    boundary: 'Publication content and reader access are not connected yet.',
  },
  shorts: {
    title: 'Nightingale Shorts',
    area: 'WATCH AND LEARN',
    summary: 'Explore reviewed short educational media.',
    workflow: ['Browse approved clips', 'Review captions and credits', 'Open related resources', 'Save or report clips'],
    boundary: 'Media catalogue and streaming are not connected yet.',
  },
  'question-bank': {
    title: 'Question Bank Management',
    area: 'TEACHING WORKSPACE',
    summary: 'Create, review and organise teaching questions within assigned subjects.',
    workflow: ['Choose a subject', 'Draft questions and explanations', 'Tag learning objectives', 'Submit for review'],
    boundary: 'Question authoring and persistence are not connected.',
  },
  'assessment-prep': {
    title: 'Examination Preparation',
    area: 'TEACHING WORKSPACE',
    summary: 'Prepare practice sets and examination plans from approved questions.',
    workflow: ['Select subjects', 'Build an examination blueprint', 'Review assessment rules', 'Preview the learner experience'],
    boundary: 'Assessment delivery and marking are not connected.',
  },
  'assignment-support': {
    title: 'Assignment Support',
    area: 'TEACHING WORKSPACE',
    summary: 'Provide learners with assignment guidance and feedback.',
    workflow: ['Review assignments', 'Share approved resources', 'Respond to learner questions', 'Review submissions'],
    boundary: 'The assignment workflow is connected separately.',
  },
  'teaching-history': {
    title: 'Teaching Activity History',
    area: 'TEACHING WORKSPACE',
    summary: 'Review teaching actions and resource revisions.',
    workflow: ['Filter by subject and date', 'Review resource changes', 'Open authorised records', 'Prepare activity summaries'],
    boundary: 'The teaching activity viewer is not connected yet.',
  },
  'academic-years': {
    title: 'Academic Years',
    area: 'INSTITUTION ADMINISTRATION',
    summary: 'Maintain institution-specific academic periods.',
    workflow: ['Create an academic year', 'Set its active state', 'Associate intakes', 'Retain historical records'],
    boundary: 'Academic-year workflows are not connected.',
    next: [{ label: 'Manage programme offerings', screen: 'programmes' }],
  },
  intakes: {
    title: 'Intakes and Cohorts',
    area: 'INSTITUTION ADMINISTRATION',
    summary: 'Organise student cohorts by programme and academic period.',
    workflow: ['Choose a programme offering', 'Create an intake', 'Link verified student records', 'Review cohort status'],
    boundary: 'Intake management is not connected.',
    next: [{ label: 'Manage official records', screen: 'records' }, { label: 'Manage access codes', screen: 'codes' }],
  },
  'institution-subscription': {
    title: 'Institution Subscription',
    area: 'INSTITUTION ADMINISTRATION',
    summary: 'Review institution access and billing records.',
    workflow: ['View current plan', 'Review invoices', 'Request renewal', 'Review access history'],
    boundary: 'Billing and entitlement workflows are not connected.',
  },
  'institution-analytics': {
    title: 'Institution Analytics',
    area: 'INSTITUTION ADMINISTRATION',
    summary: 'Review institution-scoped academic and operational summaries.',
    workflow: ['Select reporting period', 'Review aggregate counts', 'Filter by programme', 'Export approved reports'],
    boundary: 'Analytics are not connected.',
  },
  announcements: {
    title: 'Institution Announcements',
    area: 'INSTITUTION ADMINISTRATION',
    summary: 'Prepare and distribute institution updates.',
    workflow: ['Draft a message', 'Choose audience', 'Publish an announcement', 'Review delivery'],
    boundary: 'Announcement delivery is not connected.',
  },
  users: {
    title: 'Platform User Management',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review account lifecycle actions with auditable privilege controls.',
    workflow: ['Search authorised records', 'Review account status', 'Use approved recovery workflows', 'Record administrative actions'],
    boundary: 'User administration remains server-controlled.',
  },
  institutions: {
    title: 'Institution Management',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review institution profiles, compliance and programme visibility.',
    workflow: ['Review institution profile', 'Approve verified applications', 'Manage documented compliance actions', 'Retain decision history'],
    boundary: 'Institution-wide directory management is not connected.',
    next: [{ label: 'Review institution applications', screen: 'registrations' }],
  },
  'library-admin': {
    title: 'Global Academic Library',
    area: 'CONTENT GOVERNANCE',
    summary: 'Manage central platform learning resources and approved publications.',
    workflow: ['Create a resource record', 'Attach files', 'Review rights and academic quality', 'Publish or archive resources'],
    boundary: 'Resource management and storage are not connected.',
    next: [{ label: 'Review extracted knowledge', screen: 'knowledge-engine' }, { label: 'Review pending resources', screen: 'resource-review' }],
  },
  'knowledge-engine': {
    title: 'Knowledge Engine',
    area: 'CONTENT GOVERNANCE',
    summary: 'Manage document extraction, classification and searchable knowledge.',
    workflow: ['Validate uploaded files', 'Extract text', 'Review classification', 'Approve permitted indexing'],
    boundary: 'The knowledge processing service is not connected.',
  },
  'resource-review': {
    title: 'Resource Approval Queue',
    area: 'CONTENT GOVERNANCE',
    summary: 'Review teaching materials and proposed official resources.',
    workflow: ['Check ownership', 'Review academic quality', 'Approve or reject', 'Publish to the approved audience'],
    boundary: 'Resource review is not connected.',
  },
  moderation: {
    title: 'Content Moderation',
    area: 'CONTENT GOVERNANCE',
    summary: 'Review content reports, corrections and rights concerns.',
    workflow: ['Receive a report', 'Review evidence', 'Record a decision', 'Handle appeals'],
    boundary: 'Moderation workflow is not connected.',
  },
  'publications-admin': {
    title: 'Nightingale Publications Administration',
    area: 'PUBLISHING',
    summary: 'Manage publication submissions, rights and editorial decisions.',
    workflow: ['Receive submissions', 'Verify contributor rights', 'Complete review', 'Publish or withdraw'],
    boundary: 'Publication administration is not connected.',
  },
  'shorts-admin': {
    title: 'Nightingale Shorts Administration',
    area: 'PUBLISHING',
    summary: 'Review educational media before publication.',
    workflow: ['Receive media', 'Verify rights', 'Review captions and quality', 'Publish approved content'],
    boundary: 'Media catalogue and streaming are not connected.',
  },
  'platform-analytics': {
    title: 'Platform Analytics',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review privacy-conscious platform metrics.',
    workflow: ['Select a period', 'Review aggregates', 'Check data quality', 'Export approved reports'],
    boundary: 'Analytics are not connected.',
  },
  'audit-log': {
    title: 'Audit Log',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review attributable security and governance events.',
    workflow: ['Filter events', 'Inspect authorised records', 'Review recorded reasons', 'Escalate suspicious activity'],
    boundary: 'A complete audit viewer is not connected.',
  },
  'system-activity': {
    title: 'Administrator Activity History',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review administrative activity for accountability.',
    workflow: ['Review recent actions', 'Filter by actor', 'Investigate changes', 'Record follow-up'],
    boundary: 'The activity viewer is not connected.',
  },
  'announcements-admin': {
    title: 'Platform Announcements',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Prepare platform-wide service notices.',
    workflow: ['Draft a notice', 'Choose an audience', 'Publish or schedule', 'Review delivery'],
    boundary: 'Announcement delivery is not connected.',
  },
  support: {
    title: 'Support and Exceptional Cases',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Coordinate support cases requiring platform-level review.',
    workflow: ['Record a case', 'Route it to an authorised reviewer', 'Review evidence', 'Close or escalate'],
    boundary: 'General support cases are not connected.',
    next: [{ label: 'Open exceptional recovery queue', screen: 'recovery-cases' }],
  },
  settings: {
    title: 'System Configuration',
    area: 'GLOBAL ADMINISTRATION',
    summary: 'Review application settings and operational controls.',
    workflow: ['Review provider health', 'Validate configuration', 'Require privileged confirmation', 'Record changes'],
    boundary: 'Configuration remains in deployment and provider consoles.',
  },
};

export function hasModuleWorkspace(screen: ScreenId) {
  // These routes are owned by the authenticated Global Admin screens, not the generic module fallback.
  if (['users', 'institutions', 'platform-analytics', 'content-management'].includes(screen)) return false;
  return screen === 'timetable' || screen === 'hostels' || screen === 'announcements' || screen === 'finance' || screen === 'fee-structure' || screen === 'staff-reports' || screen === 'results-oversight' || Boolean(modules[screen]);
}

export default function ModuleWorkspace({
  screen,
  portal,
  staffAccessProfiles = [],
  onNavigate,
}: {
  screen: ScreenId;
  portal: Portal;
  staffAccessProfiles?: string[];
  onNavigate: (screen: ScreenId) => void;
}) {
  if (screen === 'audit-log') return <PlatformAuditWorkspace/>;
  if (screen === 'system-activity') return <PlatformAuditWorkspace activityOnly/>;
  if (screen === 'support') return <PlatformSupportWorkspace/>;
  if (screen === 'resource-review' || screen === 'library-admin') return <KnowledgeLibraryAdmin onBack={() => onNavigate('content-management')}/>;
  if (screen === 'moderation' || screen === 'shorts-admin') return <ShortsWorkspace role="global_admin"/>;
  if (screen === 'publications-admin') return <PublicationsWorkspace canManage/>;
  if (screen === 'academic-years' || screen === 'intakes' || screen === 'institution-analytics') {
    return <InstitutionOperationsWorkspace screen={screen}/>;
  }
  if (screen === 'timetable') {
    return <TimetableWorkspace role={portal}/>;
  }
  if (screen === 'hostels') {
    return <InstitutionHostelsWorkspace />;
  }
  if (screen === 'announcements') {
    return <AnnouncementsWorkspace role={portal} staffAccessProfiles={staffAccessProfiles}/>;
  }
  if (screen === 'fee-structure') return <InstitutionCourseFeeSchedules portal={portal} staffAccessProfiles={staffAccessProfiles}/>;

  if (screen === 'finance' && portal === 'global_admin') {
    return <PlatformSubscriptionWorkspace />;
  }

  if (screen === 'finance') {
    return <InstitutionFinanceWorkspace role={portal} />;
  }

  if (screen === 'staff-reports') return <InstitutionStaffReports />;
  if (screen === 'results-oversight') return <InstitutionAcademicResults />;

  if (screen === 'subscription' && (portal === 'student' || portal === 'lecturer')) {
    return <StudentSubscriptionWorkspace />;
  }

  if (screen === 'exams' && portal === 'student') {
    return <StudentExaminationHub />;
  }

  if (screen === 'exams' || screen === 'assessment-prep') {
    return <ExaminationWorkspace role={portal === 'lecturer' || screen === 'assessment-prep' ? 'lecturer' : 'student'} />;
  }

  if (screen === 'shorts') {
    const teachingStaff = portal === 'lecturer' || (portal === 'admin' && staffAccessProfiles.includes('institution_lecturer'));
    return <ShortsWorkspace role={teachingStaff ? 'lecturer' : 'student'} />;
  }

  if (screen === 'research' && portal === 'student') {
    return <StudentResearchHub />;
  }

  if (screen === 'research') {
    return <StudentResearchWorkspace />;
  }

  if (screen === 'assignments') {
    return <AssignmentWorkspace role="student" />;
  }

  if (screen === 'assignment-support') {
    return <AssignmentWorkspace role="lecturer" />;
  }

  if (screen === 'catalogue' && portal === 'student') {
    return <StudentLibraryHub />;
  }

  if (screen === 'catalogue' || screen === 'saved') {
    return (
      <StudentLibraryWorkspace
        screen={screen}
        requireSubscription={portal === 'lecturer'}
        onSubscribe={() => onNavigate('subscription')}
      />
    );
  }

  if (screen === 'materials') {
    return <StudentMaterialsWorkspace />;
  }

  if (screen === 'ai-tutor' && portal === 'student') {
    return <StudentTutorWorkspace />;
  }

  if (screen === 'notifications') {
    return <NotificationsWorkspace onNavigate={onNavigate} />;
  }

  if (screen === 'progress' && portal === 'student') {
    return <StudentProgressWorkspace />;
  }

  if (screen === 'case-studies') {
    return <ClinicalCaseWorkspace canManage={portal === 'global_admin'} />;
  }

  if (screen === 'publications') {
    return <PublicationsWorkspace canManage={portal === 'global_admin'} />;
  }

  const studentScreens: ScreenId[] = [
    'exams',
    'case-studies',
    'ai-tutor',
    'progress',
    'subscription',
  ];

  if (studentScreens.includes(screen)) {
    return <StudentModule screen={screen} />;
  }

  if (screen === 'knowledge-engine') {
    return <KnowledgeEngineWorkspace onNavigate={onNavigate} />;
  }

  const spec = modules[screen];

  if (!spec) return null;

  return (
    <>
      <Eyebrow>{spec.area} · WORKSPACE</Eyebrow>
      <h1>{spec.title}</h1>
      <p className="muted">{spec.summary}</p>

      <Card className="module-status">
        <p>{spec.boundary}</p>
      </Card>

      <div className="grid two module-workflow">
        <Card>
          <h2>Workflow</h2>
          <ol>
            {spec.workflow.map((step) => (
              <li key={step}>{step}</li>
            ))}
          </ol>
        </Card>

        <Card>
          <h2>Workspace state</h2>
          <EmptyState title="No records available">
            Records will appear here when they are created and made available
            within your authorised workspace.
          </EmptyState>
        </Card>
      </div>

      {spec.next?.length ? (
        <Card>
          <h2>Related workspaces</h2>
          <div className="button-row">
            {spec.next.map((action) => (
              <Button key={action.screen} onClick={() => onNavigate(action.screen)}>
                {action.label}
              </Button>
            ))}
          </div>
        </Card>
      ) : null}

      <Card className="callout-card">
        <h2>Access and data handling</h2>
        <p>
          Account permissions must be enforced by the server before any
          workspace data can be accessed or changed.
        </p>
      </Card>
    </>
  );
}
