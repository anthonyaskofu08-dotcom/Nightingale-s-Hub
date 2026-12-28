import { useEffect, useRef, useState } from 'react';
import { Sidebar } from '../components/Sidebar';
import { Topbar } from '../components/Topbar';
import { HeroCarousel } from '../components/ui/HeroCarousel';
import StudentScreens from '../modules/student/StudentScreens';
import LecturerScreens from '../modules/lecturer/LecturerScreens';
import AdminScreens from '../modules/institution-admin/AdminScreens';
import { accessCodes as initialCodes, programmesDemo as initialProgrammes, students as initialStudents } from '../data/demo/records';
import type { Portal, ProgrammeId, ScreenId, StudentPathway } from '../data/models';
import type { Session } from '@supabase/supabase-js';
import AuthScreens from '../modules/identity/AuthScreens';
import { isSupabaseConfigured, requireSupabase } from '../services/supabase/client';
import { getMyInstitutionStaffAccess, signOut } from '../services/identity/auth';
import { getStaffAccessAllowedScreens, type StaffAccessProfile } from '../data/institutionStaffAccess';
import InstitutionalRecords from '../modules/institution-admin/InstitutionalRecords';
import { LinkInstitutionInvitation } from '../modules/identity/AuthScreens';
import GlobalAdminScreens from '../modules/global-admin/GlobalAdminScreens';
import InstitutionAdministration from '../modules/institution-admin/InstitutionAdministration';
import StudentAccountScreens from '../modules/student/StudentAccountScreens';
import LecturerAccountScreens from '../modules/lecturer/LecturerAccountScreens';
import ModuleWorkspace, { hasModuleWorkspace } from '../modules/shared/ModuleWorkspace';

const portalForRole: Record<string, Portal> = { independent_lecturer: 'lecturer', independent_student: 'student', institutional_student: 'student', tutor: 'lecturer', lecturer: 'lecturer', institution_admin: 'admin', institution_finance: 'finance', global_admin: 'global_admin' };
const pathwayForRole: Record<string, StudentPathway> = { independent_student: 'independent', institutional_student: 'institutional' };

export default function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [ready, setReady] = useState(!isSupabaseConfigured);
  const [roleReady, setRoleReady] = useState(false);
  const [demo, setDemo] = useState(false);
  const [portal, setPortal] = useState<Portal>('student');
  const [pathway, setPathway] = useState<StudentPathway>('independent');
  const [accessError, setAccessError] = useState('');
  const [staffAccessProfiles, setStaffAccessProfiles] = useState<StaffAccessProfile[]>([]);
  const [passwordRecovery, setPasswordRecovery] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const client = requireSupabase();
    void client.auth.getSession().then(({ data }) => { setSession(data.session); setAccessError(''); setRoleReady(!data.session); setReady(true); }).catch(() => { setSession(null); setAccessError('Your secure session could not be restored. Please sign in again.'); setRoleReady(true); setReady(true); });
    const { data: listener } = client.auth.onAuthStateChange((event, nextSession) => { if (event === 'PASSWORD_RECOVERY') setPasswordRecovery(true); if (event === 'SIGNED_OUT') setPasswordRecovery(false); setSession(nextSession); setAccessError(''); setRoleReady(!nextSession); setReady(true); });
    return () => listener.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    if (passwordRecovery || location.pathname === '/reset-password') { setRoleReady(true); return; }
    if (!session?.user) { setStaffAccessProfiles([]); setRoleReady(true); return; }
    let active = true;
    setRoleReady(false);
    setStaffAccessProfiles([]);
    const resolveAccess = async () => {
      let lecturerCompletionFailed = false;
      let lecturerSetupUnavailable = false;
      let staffCompletionFailed = false;
      let staffSetupUnavailable = false;
      if (session.user.user_metadata?.registration_path === 'independent_lecturer') {
        const { error: completionError } = await requireSupabase().rpc('complete_independent_lecturer_registration');
        if (completionError) {
          lecturerCompletionFailed = true;
          lecturerSetupUnavailable = completionError.code === 'PGRST202' || completionError.code === '42883';
          console.error('[Nightingale] Independent lecturer account completion failed:', completionError);
        }
      } else if (session.user.user_metadata?.registration_path === 'independent_staff') {
        const { error: completionError } = await requireSupabase().rpc('complete_independent_staff_registration');
        if (completionError) {
          staffCompletionFailed = true;
          staffSetupUnavailable = completionError.code === 'PGRST202' || completionError.code === '42883' || completionError.code === '42P01';
          console.error('[Nightingale] Independent school staff account completion failed:', completionError);
        }
      } else if (session.user.user_metadata?.registration_path === 'independent_student') {
        const { error: completionError } = await requireSupabase().functions.invoke('complete-independent-registration', { body: {} });
        if (completionError) console.error('[Nightingale] Independent student account completion failed:', completionError);
      } else if (session.user.user_metadata?.registration_path === 'institution_applicant') {
        const { error: completionError } = await requireSupabase().functions.invoke('submit-institution-registration', { body: {} });
        if (completionError) console.error('[Nightingale] Institution application submission failed:', completionError);
      }
      const { data, error } = await requireSupabase().from('role_assignments').select('role,status').eq('user_id', session.user.id).eq('status', 'active');
      if (!active) return;
      if (error) {
        console.error('[Nightingale] Account role lookup failed:', error);
        throw error;
      }
      const roles = data?.map((item) => item.role) ?? [];
      const delegatedAccess = await getMyInstitutionStaffAccess();
      const delegatedProfiles = [...new Set(delegatedAccess.map((item) => item.access_profile))];
      if (!active) return;
      const role = ['global_admin','institution_admin','institution_finance','institutional_student','tutor','lecturer','independent_lecturer','independent_student'].find((candidate) => roles.includes(candidate) && portalForRole[candidate]);
      if (role === 'global_admin' || role === 'institution_admin') {
        setStaffAccessProfiles((role === 'institution_admin' && roles.includes('independent_lecturer') ? ['independent_lecturer'] : role === 'institution_admin' && roles.some((item) => item === 'lecturer' || item === 'tutor') ? ['institution_lecturer'] : []) as StaffAccessProfile[]);
        setPortal(portalForRole[role]);
        setPathway(pathwayForRole[role] ?? 'independent');
      } else if (
        role === 'institution_finance'
        && (delegatedProfiles.length === 0 || delegatedProfiles.every((profile) => profile === 'finance_officer'))
      ) {
        setStaffAccessProfiles([]);
        setPortal('finance');
        setPathway('independent');
      } else if (delegatedProfiles.length > 0) {
        const resolvedProfiles: StaffAccessProfile[] = [...delegatedProfiles];

        if (roles.includes('independent_lecturer')) {
          resolvedProfiles.push('independent_lecturer');
        } else if (roles.some((item) => item === 'lecturer' || item === 'tutor')) {
          resolvedProfiles.push('institution_lecturer');
        }

        setStaffAccessProfiles(resolvedProfiles);
        setPortal('admin');
        setPathway('independent');
      } else if (role) {
        setStaffAccessProfiles([]);
        setPortal(portalForRole[role]);
        setPathway(pathwayForRole[role] ?? 'independent');
      }
      else if (roles.includes('independent_staff')) {
        setAccessError('Your school staff account is verified. An institution administrator must assign you a school responsibility before you can enter the staff workspace.');
      }
      else if (staffSetupUnavailable) {
        setAccessError('Independent school staff account setup is not yet available in the connected database. The staff registration migration must be applied before this account can enter the school staff workspace.');
      } else if (staffCompletionFailed) {
        setAccessError('Your school staff account could not be activated. Confirm your email address and try again. If the problem continues, contact support.');
      } else if (lecturerSetupUnavailable) {
        setAccessError('Independent lecturer account setup is not yet available in the connected database. The database migration must be applied before this account can enter the Lecturer Portal.');
      } else if (lecturerCompletionFailed) {
        setAccessError('Your independent lecturer account could not be activated. Confirm your email address and try again. If the problem continues, contact support.');
      } else {
        setAccessError('Your account is awaiting activation. Contact your institution administrator for help.');
      }
      setRoleReady(true);
    };
    void resolveAccess().catch((error: unknown) => {
      if (!active) return;
      console.error('[Nightingale] Account permissions could not be resolved:', error);
      const details = error as { code?: string; message?: string; status?: number; context?: { status?: number } };
      const code = details?.code ?? '';
      const message = (details?.message ?? '').toLowerCase();
      if (['PGRST202','PGRST205','42883','42P01'].includes(code)) {
        setAccessError('Your account is signed in, but the connected database is missing part of the account-access setup. The administrator needs to apply the identity and staff-access migrations.');
      } else if (code === '42501' || message.includes('permission denied')) {
        setAccessError('Your account is signed in, but its school access record could not be read. Ask your school administrator to review your assigned role.');
      } else if (details?.status === 401 || details?.context?.status === 401 || message.includes('jwt expired')) {
        setAccessError('Your sign-in session has expired. Sign in again to continue.');
      } else {
        setAccessError('We could not verify your account access just now. Check your connection and sign in again. If it continues, ask your administrator to review your account.');
      }
      setRoleReady(true);
    });
    return () => { active = false; };
  }, [session, passwordRecovery]);

  if (location.pathname === '/reset-password') return <AuthScreens recoveryValid={passwordRecovery} onSession={(nextSession) => setSession(nextSession)} onDemo={() => setDemo(true)}/>;
  if (session && location.pathname === '/invitation') return <LinkInstitutionInvitation session={session} onLinked={() => location.replace('/')}/>;
  if (session && !roleReady && !accessError) return <main className="identity-page"><p>Loading your secure account permissions...</p></main>;
  if (session && !accessError) return <DemoApp key={`${portal}-${pathway}`} authenticated userId={session.user.id} displayName={String(session.user.user_metadata?.display_name ?? session.user.email ?? 'My account')} onLogout={() => { void signOut().catch((error: unknown) => { console.error("[Nightingale] Sign out failed:", error); window.alert("We could not complete sign out. Please check your connection and try again."); }); }} initialPortal={portal} initialPathway={pathway} staffAccessProfiles={staffAccessProfiles}/>;
  if (demo) return <DemoApp onLogout={() => setDemo(false)} initialPortal="student" initialPathway="independent"/>;
  if (!ready) return <main className="identity-page"><p>Loading secure account session...</p></main>;
  if (session && accessError) return <main className="identity-page"><div className="identity-card"><h1>{session.user.user_metadata?.registration_path === 'institution_applicant' ? 'Application pending review' : 'Account access'}</h1><p>{session.user.user_metadata?.registration_path === 'institution_applicant' ? 'Your email-confirmed institution application is submitted for review. No institution administrator access is active until verification and approval.' : accessError}</p><button className="button" onClick={() => void signOut()}>Log out</button></div></main>;
  return <AuthScreens recoveryValid={passwordRecovery} onSession={(nextSession) => setSession(nextSession)} onDemo={() => setDemo(true)}/>;
}

const labels: Record<ScreenId, string> = {
  overview: 'Overview', catalogue: 'Library', learning: 'Learning Resource', saved: 'Saved Resources', materials: 'My Study Materials', workspace: 'Academic Workspace', activity: 'Learning Activity & Progress', profile: 'My Profile', finance: 'Institution Finance',
  subjects: 'My Subjects', resources: 'Learning Resources', upload: 'Educational Materials', 'students-activity': 'Student Activity', programmes: 'Programme Management', students: 'Student Management', lecturers: 'Staff and Delegated Access', codes: 'Access Codes', academics: 'Academic Administration', records: 'Registers and Imports', invitations: 'Account Invitations', registrations: 'Institution Review', 'catalogue-admin': 'Academic Catalogue', 'recovery-cases': 'Exceptional Recovery Cases',
  exams: 'Examination Centre', research: 'Assignment Research', assignments: 'Assignments', 'case-studies': 'Clinical Case Studies', pharmacology: 'Pharmacology Centre', 'anatomy-lab': 'Anatomy and Physiology Lab', 'ai-tutor': 'AI Nursing Tutor', progress: 'Progress Centre', notifications: 'Notifications', subscription: 'My Subscription', publications: 'Nightingale Publications', shorts: 'Shorts',
  'question-bank': 'Question Bank Management', 'assessment-prep': 'Examination Centre', 'assignment-support': 'Assignment Support', 'teaching-history': 'Teaching Activity History',
  'academic-years': 'Academic Years', intakes: 'Intakes and Cohorts', 'institution-subscription': 'Institution Subscription', 'institution-analytics': 'Institution Analytics', announcements: 'Institution Announcements', timetable: 'Timetable and Classroom', hostels: 'Hostel Management',
  'content-management': 'Platform Content Management', users: 'Platform User Management', institutions: 'Institution Management', 'library-admin': 'Global Academic Library', 'knowledge-engine': 'Knowledge Engine', 'resource-review': 'Resource Approval Queue', moderation: 'Content Moderation', 'publications-admin': 'Nightingale Publications Administration', 'shorts-admin': 'Nightingale Shorts Administration', 'platform-analytics': 'Platform Analytics', 'audit-log': 'Audit Log', 'announcements-admin': 'Platform Announcements', support: 'Support and Exceptional Cases', settings: 'System Configuration', 'system-activity': 'Administrator Activity History',
};

function DemoApp({ authenticated = false, userId, displayName, onLogout, initialPortal, initialPathway, staffAccessProfiles = [] }: { authenticated?: boolean; userId?: string; displayName?: string; onLogout: () => void; initialPortal: Portal; initialPathway: StudentPathway; staffAccessProfiles?: StaffAccessProfile[] }) {
  const [portal, setPortal] = useState<Portal>(initialPortal);
  const [pathway, setPathway] = useState<StudentPathway>(initialPathway);
  const [screen, setScreen] = useState<ScreenId>('overview');
  const [mobile, setMobile] = useState(() => window.matchMedia('(max-width: 820px)').matches);
  const [menuOpen, setMenuOpen] = useState(false);
  const [programme, setProgramme] = useState<ProgrammeId>('diploma-nursing');
  const [academicDetails, setAcademicDetails] = useState('');
  const [selected, setSelected] = useState('d1');
  const [bookmarks, setBookmarks] = useState<string[]>(['d2']);
  const [fileName, setFileName] = useState('');
  const [toast, setToast] = useState('');
  const [demoStudents, setDemoStudents] = useState(initialStudents);
  const [demoProgrammes, setDemoProgrammes] = useState(initialProgrammes);
  const [demoCodes, setDemoCodes] = useState(initialCodes);
  const titleRef = useRef<HTMLDivElement>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!authenticated || !userId || portal !== 'student') {
      setAcademicDetails('');
      return;
    }

    let active = true;

    const loadAcademicDetails = async () => {
      const client = requireSupabase();
      const { data: profileRows, error: profileError } = await client.rpc('get_my_student_profile');
      const profile = Array.isArray(profileRows) ? profileRows[0] : profileRows;

      if (!profileError && profile) {
        const details = [
          profile.admission_number ? `ADM ${profile.admission_number}` : null,
          profile.programme_name,
          profile.academic_level,
          profile.year_of_study ? `Year ${profile.year_of_study}` : null,
          profile.institution_name,
        ].filter(Boolean).join(' · ');
        if (active) setAcademicDetails([
          ...details.split(' · ').filter(Boolean),
          profile.fee_account_reference ? `Fee account ${profile.fee_account_reference}` : 'Fee account not assigned',
          'Current semester not recorded',
        ].join(' · ') || 'Academic details unavailable');
        return;
      }

      // Keep existing academic details visible until the profile-summary
      // migration is applied; the new RPC adds admission and fee identifiers.
      const { data: enrolment, error } = await client
        .from('student_enrolments')
        .select('programme_id,learning_level_id,institution_id,year_of_study')
        .eq('user_id', userId)
        .eq('status', 'active')
        .order('created_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) throw error;
      if (!enrolment) {
        if (active) setAcademicDetails('No active enrolment found');
        return;
      }

      const [programmeResult, levelResult, institutionResult] = await Promise.all([
        client.from('programmes').select('name').eq('id', enrolment.programme_id).maybeSingle(),
        client.from('learning_levels').select('name').eq('id', enrolment.learning_level_id).maybeSingle(),
        enrolment.institution_id
          ? client.from('institutions').select('name').eq('id', enrolment.institution_id).maybeSingle()
          : Promise.resolve({ data: null, error: null }),
      ]);

      if (programmeResult.error) throw programmeResult.error;
      if (levelResult.error) throw levelResult.error;
      if (institutionResult.error) throw institutionResult.error;

      const details = [
        programmeResult.data?.name,
        levelResult.data?.name,
        enrolment.year_of_study ? `Year ${enrolment.year_of_study}` : null,
        institutionResult.data?.name,
      ].filter(Boolean).join(' · ');

      if (active) setAcademicDetails(`${details || 'Academic details unavailable'} · Current semester not recorded`);
    };

    void loadAcademicDetails().catch(() => {
      if (active) setAcademicDetails('Academic details could not be loaded');
    });

    return () => { active = false; };
  }, [authenticated, userId, portal]);

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 3200);
    return () => window.clearTimeout(timer);
  }, [toast]);

  useEffect(() => {
    const onResize = () => { const next = window.matchMedia('(max-width: 820px)').matches; setMobile(next); if (!next) setMenuOpen(false); };
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape' && menuOpen) { setMenuOpen(false); menuButtonRef.current?.focus(); } };
    window.addEventListener('resize', onResize);
    document.addEventListener('keydown', onKey);
    return () => { window.removeEventListener('resize', onResize); document.removeEventListener('keydown', onKey); };
  }, [menuOpen]);

  useEffect(() => {
    document.body.classList.toggle('menu-open', menuOpen && mobile);
    if (menuOpen && mobile) document.querySelector<HTMLButtonElement>('.close-menu')?.focus();
    return () => document.body.classList.remove('menu-open');
  }, [menuOpen, mobile]);

  const notify = (message: string) => setToast(message);
  const navigate = (next: ScreenId) => {
    const restrictedStaffProfiles = staffAccessProfiles.filter((profile) => profile !== 'independent_lecturer' && profile !== 'institution_lecturer');
    if (portal === 'admin' && restrictedStaffProfiles.length > 0 && !getStaffAccessAllowedScreens(staffAccessProfiles).has(next)) {
      notify('This page is outside your delegated school responsibility.');
      return;
    }
    setScreen(next);
    titleRef.current?.focus();
  };
  const changePortal = (next: Portal) => {
    setPortal(next);
    setScreen('overview');
  };
  const toggleBookmark = (id: string) => {
    setBookmarks((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
    notify(bookmarks.includes(id) ? 'Removed from saved resources in this preview.' : 'Saved for this preview session.');
  };

  return <div className="app-shell">
    <Sidebar portal={portal} activeScreen={screen} isOpen={menuOpen} mobile={mobile} onNavigate={navigate} onClose={() => setMenuOpen(false)} authenticated={authenticated} displayName={displayName} staffAccessProfiles={staffAccessProfiles}/>
    <main className="main-content" inert={mobile && menuOpen}>
      <Topbar portal={portal} pathway={pathway} title={labels[screen]} titleRef={titleRef} menuOpen={menuOpen} menuButtonRef={menuButtonRef} onMenuToggle={() => setMenuOpen((value) => !value)} onPortalChange={changePortal} onPathwayChange={setPathway} demoMode={!authenticated} onLogout={onLogout} displayName={displayName} academicDetails={academicDetails} onOverview={() => navigate('overview')} onNavigate={navigate}/>
      <div className="content">

        {screen === 'overview' && <HeroCarousel />}
        {hasModuleWorkspace(screen) && <ModuleWorkspace screen={screen} portal={portal} onNavigate={navigate}/>}
        {!hasModuleWorkspace(screen) && portal === 'student' && authenticated && ['overview','workspace','profile','activity'].includes(screen) && <StudentAccountScreens screen={screen} pathway={pathway} displayName={displayName ?? 'Student'} notify={notify}/>}
        {!hasModuleWorkspace(screen) && portal === 'student' && (!authenticated || !['overview','workspace','profile','activity'].includes(screen)) && <StudentScreens screen={screen} programme={programme} pathway={pathway} bookmarks={bookmarks} selected={selected} setProgramme={setProgramme} setScreen={navigate} openResource={(id) => { setSelected(id); navigate('learning'); }} toggleBookmark={toggleBookmark} notify={notify} fileName={fileName} setFileName={setFileName}/>}
        {!hasModuleWorkspace(screen) && portal === 'lecturer' && (!authenticated || !['overview','subjects','students-activity','profile','resources','upload'].includes(screen)) && <LecturerScreens screen={screen} notify={notify} fileName={fileName} setFileName={setFileName}/>}
        {!hasModuleWorkspace(screen) && portal === 'lecturer' && authenticated && ['overview','subjects','students-activity','profile','resources','upload'].includes(screen) && <LecturerAccountScreens screen={screen} displayName={displayName ?? 'Tutor'} notify={notify}/>}
        {!hasModuleWorkspace(screen) && portal === 'admin' && authenticated && ['records','invitations','students','lecturers'].includes(screen) && <InstitutionalRecords
           mode={screen as 'records' | 'invitations' | 'students' | 'lecturers'}
           notify={notify}
           canDelegate={staffAccessProfiles.every((profile) => profile === 'independent_lecturer' || profile === 'institution_lecturer')}
           canBulkImport={staffAccessProfiles.every((profile) => profile === 'independent_lecturer' || profile === 'institution_lecturer') || staffAccessProfiles.includes('registrar')}
           allowedAccountTypes={screen === 'invitations' ? ['tutor'] : staffAccessProfiles.includes('registrar') ? ['student'] : staffAccessProfiles.includes('head_of_department') ? ['tutor'] : ['student','tutor']}
         />}
        {!hasModuleWorkspace(screen) && portal === 'admin' && authenticated && ['overview','profile','programmes','academics'].includes(screen) && <InstitutionAdministration screen={screen} notify={notify} staffAccessProfiles={staffAccessProfiles.filter((profile) => profile !== 'independent_lecturer' && profile !== 'institution_lecturer')}/>}
        {!hasModuleWorkspace(screen) && portal === 'global_admin' && authenticated && <GlobalAdminScreens screen={screen} notify={notify}/>}
        {!hasModuleWorkspace(screen) && portal === 'global_admin' && !authenticated && <section className="panel callout-card"><p className="eyebrow">GLOBAL ADMINISTRATION - PREVIEW</p><h2>Sign in required for platform governance</h2><p className="muted">Global administrator tools operate strictly on authenticated server records and are not simulated in demo mode.</p></section>}
        {!hasModuleWorkspace(screen) && portal === 'admin' && (!authenticated || !['overview','profile','programmes','students','lecturers','academics','records','invitations'].includes(screen)) && <AdminScreens screen={screen} notify={notify} programmes={demoProgrammes} addProgramme={(name) => setDemoProgrammes((items) => [...items, { name, award: 'Unspecified demo award', learners: '0', status: 'Demo draft' }])} students={demoStudents} addStudent={(name) => setDemoStudents((items) => [...items, { name, id: `DEMO-${items.length + 1}`, programme: 'Not assigned', level: 'Unassigned', status: 'Demo only' }])} codes={demoCodes} addCode={() => setDemoCodes((items) => [...items, { code: `PREVIEW-${String(items.length + 1).padStart(2, '0')}`, programme: 'Unassigned demo programme', places: '0 / 0', expiry: 'Not set', status: 'Not valid' }])} revokeCode={(code) => { setDemoCodes((items) => items.map((item) => item.code === code ? { ...item, status: 'Revoked locally - demo' } : item)); notify('Code marked revoked in this preview only; it was never a valid access code.'); }}/>}
      </div>
    </main>
    {toast && <div className="toast" role="status" aria-live="polite">{toast}</div>}
  </div>;
}
