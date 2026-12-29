import { useEffect, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { isSupabaseConfigured, requireSupabase } from '../../services/supabase/client';
import { loginIndependent, loginInstitutional, loginSchoolStaff, redeemInstitutionalInvitation, registerIndependentStudent, registerIndependentLecturer, registerIndependentStaff, requestPasswordRecovery, updateRecoveredPassword, signOut, requestStudentActivation, completeStudentActivation } from '../../services/identity/auth';
import { linkIndependentAccount, registerInstitutionApplicant } from '../../services/identity/auth';
import { Button } from '../../components/ui/Primitives';

type Props = { onSession: (session: Session) => void; recoveryValid: boolean };
type Choice = {
  id: string;
  name: string;
  programme_id?: string;
};
const styles = { page: 'identity-page', card: 'identity-card' };

export default function AuthScreens({ onSession, recoveryValid }: Props) {
  const [path, setPath] = useState(`${location.pathname}${location.search}`);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [programmes, setProgrammes] = useState<Choice[]>([]);
  const [levels, setLevels] = useState<Choice[]>([]);
  const [catalogueError, setCatalogueError] = useState('');
  const [institutions, setInstitutions] = useState<Choice[]>([]);
  const [token, setToken] = useState(new URLSearchParams(location.search).get('token') ?? '');

  useEffect(() => {
    const onPop = () => setPath(`${location.pathname}${location.search}`);
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);
  useEffect(() => { if (new URLSearchParams(location.search).has('token')) history.replaceState({}, '', '/invitation'); }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;

    const client = requireSupabase();

    void Promise.all([
      client.from('programmes').select('id,name').eq('active', true).order('name'),
      client.from('learning_levels').select('id,name,programme_id').eq('active', true).order('sort_order'),
      client.from('institutions').select('id,name').eq('status', 'published').order('name'),
    ]).then(([p, l, i]) => {
      if (p.error || l.error) {
        setCatalogueError(
          p.error?.message || l.error?.message || 'Academic catalogues could not be loaded.'
        );
        return;
      }

      setCatalogueError('');
      setProgrammes(p.data ?? []);
      setLevels(l.data ?? []);

      if (i.data) setInstitutions(i.data);
    }).catch((cause) => {
      setCatalogueError(
        cause instanceof Error ? cause.message : 'Academic catalogues could not be loaded.'
      );
    });
  }, []);

  const go = (to: string) => { history.pushState({}, '', to); setPath(to); setError(''); setMessage(''); };
  const submit = async (event: FormEvent, action: () => Promise<unknown>, success?: string, nextRoute?: string) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await action();
      const session = (result as { session?: Session | null; data?: { session?: Session | null } })?.session ?? (result as { data?: { session?: Session | null } })?.data?.session;
      if (nextRoute) { go(nextRoute); setMessage(success ?? 'Request completed.'); }
      else if (session) onSession(session);
      else setMessage(success ?? 'Request received. Check your email or follow the secure setup link.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'We could not complete that request. Please try again.'); }
    finally { setBusy(false); }
  };

    const route = path.split('?')[0];
  const query = new URLSearchParams(path.split('?')[1] ?? '');
  let body: ReactNode;

  if (route === '/register') {
    body = <RegistrationChoice go={go} back={() => go('/')}/>;
  }
  else if (route === '/register/independent') {
    body = <RegistrationForm programmes={programmes} levels={levels} catalogueError={catalogueError} busy={busy} error={error} message={message} back={() => go('/register')} submit={submit}/>;
  }
  else if (route === '/register/tutor' || route === '/register/staff') {
    body = <InstitutionStaffRegistrationNotice go={go} back={() => go('/register')} />;
  }
  else if (route === '/register/lecturer') {
    body = <IndependentLecturerRegistration busy={busy} error={error} message={message} back={() => go('/register')} submit={submit} />;
  }

  else if (route === '/login/institution') {
    body = <InstitutionLogin institutions={institutions} busy={busy} error={error} message={message} back={() => go('/')} go={go} submit={submit}/>;
  }
  else if (route === '/activate/student') {
    body = <StudentActivation onSession={onSession} go={go}/>;
  }
  else if (route === '/login/staff') {
    body = <SchoolStaffLogin busy={busy} error={error} message={message} back={() => go('/login/institution')} submit={submit}/>;
  }
  else if (route === '/login') {
    body = <Login busy={busy} error={error} message={message} back={() => go('/')} go={go} submit={submit}/>;
  }
  else if (route === '/forgot-password') {
    body = <ForgotPassword busy={busy} error={error} message={message} back={() => go('/login')} submit={submit}/>;
  }
  else if (route === '/reset-password') {
    body = <ResetPassword busy={busy} error={error} message={message} recoveryValid={recoveryValid} go={go} submit={submit}/>;
  }
  else if (route === '/register/institution') {
    body = <InstitutionRegistration back={() => go('/register')} busy={busy} error={error} message={message} submit={submit}/>;
  }
  else if (route === '/staff-invitation') {
    body = <><p className="identity-kicker">STAFF INVITATION</p><h1>Open your invitation email</h1><p className="muted">Use the secure link sent to your email address to verify your account and finish setting your password.</p><Button variant="primary" onClick={() => go('/login/staff')}>School staff login</Button></>;
  }
  else if (route === '/invitation') {
    body = <Invitation token={token || query.get('token') || ''} setToken={setToken} busy={busy} error={error} message={message} submit={submit}/>;
  }
  else {
    body = <Welcome go={go}/>;
  }
  return <main className={styles.page}><header className="identity-brand"><div><b>Nightingale&apos;s Hub</b></div></header>{!isSupabaseConfigured && <div className="identity-notice"><b>Account connection unavailable</b><br/>Secure account services are not connected. Please contact the platform administrator.</div>}<div className={styles.card}>{body}</div><footer className="identity-footer">Secure account access - Student learning platform</footer></main>;
}
function RegistrationChoice({ go, back }: {
  go: (to: string) => void;
  back: () => void;
}) {
  return <>
    <button className="text-button" onClick={back}>Back</button>
    <h1>Create an account</h1>
    <div className="identity-actions">
      <Button variant="primary" onClick={() => go('/register/independent')}>
        Student Account
      </Button>
      <Button onClick={() => go('/register/lecturer')}>
        Independent Tutor / Lecturer Account
      </Button>
      <Button onClick={() => go('/register/institution')}>
        Create a School Account
      </Button>
    </div>
    <p className="identity-small">
      Already have an account? <a href="/login" onClick={(e) => {
        e.preventDefault();
        go('/login');
      }}>Log in</a>
    </p>
  </>;
}

function TutorRegistrationNotice({ go, back }: { go: (to: string) => void; back: () => void }) {
  return <>
    <button className="text-button" onClick={back}>Back</button>
    <p className="identity-kicker">LECTURER AND TUTOR ACCESS</p>
    <h1>Institution-employed lecturer access</h1>
    <p className="muted">
      If you teach for a college or university, your institution issues your Tutor ID and invitation. Independent lecturers can create their own account without an institutional invitation.
    </p>
    <div className="callout">
      If your institution administrator has sent you an invitation link or token, use it below to verify your Tutor ID and set your password.
    </div>
    <div className="identity-actions">
      <Button variant="primary" onClick={() => go('/invitation')}>
        Set up account with invitation
      </Button>
      <Button onClick={() => go('/login/institution')}>
        Log in with Tutor ID
      </Button>
    </div>
  </>;
}


function InstitutionStaffRegistrationNotice({go,back}:{go:(to:string)=>void;back:()=>void}) {
  return <>
    <button className="text-button" onClick={back}>Back</button>
    <h1>School staff access</h1>
    <p className="muted">Your School Administrator sends your invitation to your email address.</p>
    <Button variant="primary" onClick={()=>go('/login/staff')}>School staff login</Button>
  </>;
}

function IndependentLecturerRegistration(p: {
  busy: boolean;
  error: string;
  message: string;
  back: () => void;
  submit: (event: FormEvent, action: () => Promise<unknown>, success?: string) => void;
}) {
  return <>
    <button className="text-button" onClick={p.back}>Back</button>
    <p className="identity-kicker">INDEPENDENT LECTURER</p>
    <h1>Create your lecturer account</h1>
    <p className="muted">Register directly without a school code, Tutor ID, or institutional invitation.</p>
    <form onSubmit={(event) => p.submit(event, async () => {
      const form = new FormData(event.currentTarget);
      return registerIndependentLecturer({
        name: String(form.get('name')),
        email: String(form.get('email')),
        password: String(form.get('password')),
      });
    }, 'Check your email to verify your lecturer account. Independent lecturer access to premium notes and resources requires a subscription.')}>
      <Field name="name" label="Full name" autoComplete="name" required />
      <Field name="email" label="Email address" type="email" autoComplete="email" required />
      <Field name="password" label="Password" type="password" autoComplete="new-password" minLength={10} required />
      <Feedback error={p.error} message={p.message} />
      <Button variant="primary" type="submit" disabled={p.busy}>
        {p.busy ? 'Creating account...' : 'Create lecturer account'}
      </Button>
    </form>
    <p className="identity-small">Employed by an institution? Use the institution-issued Tutor ID and invitation instead.</p>
  </>;
}

function IndependentStaffRegistration(p: {
  busy: boolean;
  error: string;
  message: string;
  back: () => void;
  submit: (event: FormEvent, action: () => Promise<unknown>, success?: string) => void;
}) {
  return <>
    <button className="text-button" onClick={p.back}>Back</button>
    <p className="identity-kicker">INDEPENDENT SCHOOL STAFF</p>
    <h1>Create your school staff account</h1>
    <p className="muted">Create your own secure account. It does not give you school administration access until an institution administrator assigns you a responsibility.</p>
    <form onSubmit={(event) => p.submit(event, async () => {
      const form = new FormData(event.currentTarget);
      return registerIndependentStaff({
        name: String(form.get('name')),
        email: String(form.get('email')),
        password: String(form.get('password')),
      });
    }, 'Check your email to verify your staff account. Your institution administrator can then assign your school responsibilities.')}>
      <Field name="name" label="Full name" autoComplete="name" required />
      <Field name="email" label="Email address" type="email" autoComplete="email" required />
      <Field name="password" label="Password" type="password" autoComplete="new-password" minLength={10} required />
      <Feedback error={p.error} message={p.message} />
      <Button variant="primary" type="submit" disabled={p.busy}>
        {p.busy ? 'Creating account...' : 'Create school staff account'}
      </Button>
    </form>
    <p className="identity-small">If you teach independently, choose Independent Lecturer Account. Institution-employed lecturers and tutors should use their institution-issued Tutor ID and invitation.</p>
  </>;
}

function Welcome({ go }: { go: (to: string) => void }) {
  return <>
    <p className="identity-kicker">WELCOME</p>
    <h1>Learning with Ease.</h1>
    <p className="muted">
      A dedicated learning space for nursing students, tutors and institutions.
    </p>

    <div className="identity-actions">
      <Button variant="primary" onClick={() => go('/login')}>
        Log in
      </Button>
      <Button onClick={() => go('/register')}>
        Create an Account
      </Button>
    </div>

    <div className="identity-separator">Institutional account</div>

    <Button onClick={() => go('/login/institution')}>
      Log in with ADM or Tutor ID
    </Button>

    <p className="identity-small">
      Have an institution invitation?{' '}
      <a href="/invitation" onClick={(e) => {
        e.preventDefault();
        go('/invitation');
      }}>
        Set up your account
      </a>
    </p>
  </>;
}

function RegistrationForm(p: {
  programmes: Choice[];
  levels: Choice[];
  catalogueError: string;
  busy: boolean;
  error: string;
  message: string;
  back: () => void;
  submit: (event: FormEvent, action: () => Promise<unknown>, success?: string) => void;
}) {
  const [selectedProgramme, setSelectedProgramme] = useState('');
  const [selectedLevel, setSelectedLevel] = useState('');

  const availableLevels = p.levels.filter(
    (level) => level.programme_id === selectedProgramme
  );

  return <>
    <button className="text-button" onClick={p.back}>Back</button>
    <p className="identity-kicker">INDEPENDENT LEARNER</p>
    <h1>Create your account</h1>
    <p className="muted">No institution or admission number is needed.</p>

    <form onSubmit={(e) => p.submit(e, async () => {
      const form = new FormData(e.currentTarget);

      return registerIndependentStudent({
        name: String(form.get('name')),
        email: String(form.get('email')),
        password: String(form.get('password')),
        programmeId: String(form.get('programme')),
        learningLevelId: String(form.get('level'))
      });
    }, 'Check your email to verify your account. You can use the independent learner pathway without joining an institution.')}>
      <Field name="name" label="Full name" autoComplete="name" required/>
      <Field name="email" label="Email address" type="email" autoComplete="email" required/>
      <Field name="password" label="Password" type="password" autoComplete="new-password" minLength={10} required/>

      <Select
        name="programme"
        label="Programme"
        options={p.programmes}
        empty="Choose your programme"
        value={selectedProgramme}
        onChange={(e) => {
          setSelectedProgramme(e.target.value);
          setSelectedLevel('');
        }}
      />

      <Select
        name="level"
        label="Academic year and semester"
        options={availableLevels}
        empty={!selectedProgramme ? 'Choose a programme first' : 'Choose your academic level'}
        value={selectedLevel}
        onChange={(e) => setSelectedLevel(e.target.value)}
        disabled={!selectedProgramme || !availableLevels.length}
      />

      <Feedback error={p.catalogueError || p.error} message={p.message}/>

      <Button
        variant="primary"
        type="submit"
        disabled={p.busy || !p.programmes.length || !selectedProgramme || !selectedLevel || !availableLevels.length || !!p.catalogueError}
      >
        {p.busy ? 'Creating account...' : 'Create account'}
      </Button>
    </form>
  </>;
}

function Login(p: { busy: boolean; error: string; message: string; back: () => void; go: (to: string) => void; submit: (event: FormEvent, action: () => Promise<unknown>) => void }) { return <><button className="text-button" onClick={p.back}>Back</button><p className="identity-kicker">ACCOUNT ACCESS</p><h1>Log in</h1><form onSubmit={(e) => p.submit(e, async () => { const f = new FormData(e.currentTarget); return loginIndependent(String(f.get('email')), String(f.get('password'))); })}><Field name="email" label="Email address" type="email" autoComplete="username" required/><Field name="password" label="Password" type="password" autoComplete="current-password" required/><div className="identity-link-row"><a href="/forgot-password" onClick={(e) => { e.preventDefault(); p.go('/forgot-password'); }}>Forgot password?</a><a href="/login/institution" onClick={(e) => { e.preventDefault(); p.go('/login/institution'); }}>Institutional login</a><a href="/login/staff" onClick={(e) => { e.preventDefault(); p.go('/login/staff'); }}>School staff login</a></div><Feedback error={p.error} message={p.message}/><Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Signing in...' : 'Log in'}</Button></form></>; }

function InstitutionLogin(p: { institutions: Choice[]; busy: boolean; error: string; message: string; back: () => void; go: (to: string) => void; submit: (event: FormEvent, action: () => Promise<unknown>) => void }) {
  const [accountType, setAccountType] = useState<'student' | 'tutor'>('student');
  return <>
    <button className="text-button" onClick={p.back}>Back</button>
    <p className="identity-kicker">INSTITUTIONAL ACCESS</p>
    <h1>Log in to your school</h1>
    <form onSubmit={(e) => p.submit(e, async () => {
      const f = new FormData(e.currentTarget);
      return loginInstitutional({
        ...(accountType === 'student' ? { schoolCode: String(f.get('schoolCode')) } : { institutionId: String(f.get('institution')) }),
        identifier: String(f.get('identifier')),
        accountType,
        password: String(f.get('password')),
      });
    })}>
      <label className="field-label">Account type<select value={accountType} onChange={(e) => setAccountType(e.target.value as 'student' | 'tutor')}><option value="student">Student · Admission Number</option><option value="tutor">Lecturer or tutor · Tutor ID</option></select></label>
      {accountType === 'student'
        ? <Field name="schoolCode" label="School code" autoComplete="organization" required/>
        : <Select name="institution" label="Institution" options={p.institutions} empty="No published institutions are available"/>}
      <Field name="identifier" label={accountType === 'student' ? 'Admission Number' : 'Tutor ID'} autoComplete="username" required/>
      <Field name="password" label="Password" type="password" autoComplete="current-password" required/>
      <Feedback error={p.error} message={p.message}/>
      <Button variant="primary" type="submit" disabled={p.busy || (accountType === 'tutor' && !p.institutions.length)}>{p.busy ? 'Signing in...' : 'Log in'}</Button>
    </form>
    {accountType === 'student' && <p className="identity-small">First time here? <a href="/activate/student" onClick={(e) => { e.preventDefault(); p.go('/activate/student'); }}>Activate your student account with a one-time code</a>.</p>}
    <p className="identity-small">School staff? <a href="/login/staff" onClick={(e) => { e.preventDefault(); p.go('/login/staff'); }}>Sign in with your school code and staff number</a>.</p>
    <p className="identity-small">Need account recovery? Contact your institution administrator. They cannot see or set your password.</p>
  </>;
}

function SchoolStaffLogin(p: { busy: boolean; error: string; message: string; back: () => void; submit: (event: FormEvent, action: () => Promise<unknown>) => void }) {
  return <>
    <button className="text-button" onClick={p.back}>Back</button>
    <p className="identity-kicker">SCHOOL STAFF ACCESS</p>
    <h1>Log in to your school</h1>
    <p className="muted">Use the school code and individual staff number issued by your institution, together with your own password.</p>
    <form onSubmit={(e) => p.submit(e, async () => {
      const f = new FormData(e.currentTarget);
      return loginSchoolStaff({
        schoolCode: String(f.get('schoolCode')),
        staffNumber: String(f.get('staffNumber')),
        password: String(f.get('password')),
      });
    })}>
      <Field name="schoolCode" label="School code" autoComplete="organization" required/>
      <Field name="staffNumber" label="Your staff number" autoComplete="username" required/>
      <Field name="password" label="Your password" type="password" autoComplete="current-password" required/>
      <Feedback error={p.error} message={p.message}/>
      <Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Signing in...' : 'Log in to school workspace'}</Button>
    </form>
    <p className="identity-small">Your school administrator can confirm your staff number and current responsibilities. Your password remains private.</p>
  </>;
}


function StudentActivation({ onSession, go }: { onSession: (session: Session) => void; go: (to: string) => void }) {
  const [schoolCode, setSchoolCode] = useState('');
  const [admissionNumber, setAdmissionNumber] = useState('');
  const [channel, setChannel] = useState<'email' | 'phone'>('email');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [step, setStep] = useState<'request' | 'verify'>('request');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const requestCode = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError(''); setMessage('');
    try {
      const result = await requestStudentActivation({ schoolCode, admissionNumber, channel });
      if (result?.deliveryChannel === 'email' || result?.deliveryChannel === 'phone') setChannel(result.deliveryChannel);
      setStep('verify');
      setMessage('If these details match an authorised student record, a one-time code has been sent to the official contact on file.');
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The code could not be sent. Try again or contact your school.'); }
    finally { setBusy(false); }
  };
  const verify = async (event: FormEvent) => {
    event.preventDefault(); setBusy(true); setError('');
    try {
      const session = await completeStudentActivation({ schoolCode, admissionNumber, channel, code, password });
      if (!session) throw new Error('Your account was activated. Please log in using your school code and admission number.');
      onSession(session);
    } catch (cause) { setError(cause instanceof Error ? cause.message : 'The activation code could not be verified.'); }
    finally { setBusy(false); }
  };
  return <>
    <button className="text-button" onClick={() => go('/login/institution')}>Back to login</button>
    <p className="identity-kicker">STUDENT ACCOUNT ACTIVATION</p>
    <h1>Activate your school account</h1>
    {step === 'request' && <p className="muted">Use your official school-registered contact. If an official email is on file, it is preferred to link an existing Nightingale account and preserve your learning history. Your school controls these contact details.</p>}
    {step === 'request' ? <form onSubmit={(event) => void requestCode(event)}>
      <Field name="schoolCode" label="School code" value={schoolCode} onChange={(event) => setSchoolCode(event.target.value.toUpperCase())} required/>
      <Field name="admissionNumber" label="Admission Number" value={admissionNumber} onChange={(event) => setAdmissionNumber(event.target.value)} required/>
      <label className="field-label">Send code to<select value={channel} onChange={(event) => setChannel(event.target.value as 'email' | 'phone')}><option value="email">Official registered email</option><option value="phone">Official registered phone</option></select></label>
      <Feedback error={error} message={message}/>
      <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Sending code…' : 'Send one-time code'}</Button>
    </form> : <form onSubmit={(event) => void verify(event)}>
      <p className="muted">Enter the one-time code sent to the official {channel === 'email' ? 'email address' : 'phone number'} registered by your school. Your name and admission details come from the school's register.</p>
      <Field name="code" label="One-time code" value={code} onChange={(event) => setCode(event.target.value.trim())} required/>
      <Field name="password" label="Create your password" type="password" value={password} onChange={(event) => setPassword(event.target.value)} minLength={10} autoComplete="new-password" required/>
      <Feedback error={error} message={message}/>
      <Button variant="primary" type="submit" disabled={busy}>{busy ? 'Activating account…' : 'Verify code and activate'}</Button>
      <Button type="button" disabled={busy} onClick={() => { setStep('request'); setCode(''); setPassword(''); setError(''); setMessage(''); }}>Request another code</Button>
    </form>}
  </>;
}

function Invitation(p: { token: string; setToken: (value: string) => void; busy: boolean; error: string; message: string; submit: (event: FormEvent, action: () => Promise<unknown>) => void }) { return <><p className="identity-kicker">INSTITUTION INVITATION</p><h1>Set up your account</h1><p className="muted">Your official name, institution, programme and account type come from the verified institution record. Use the identifier assigned to you.</p><div className="callout">Already have an independent Nightingale&apos;s Hub account? Log in first, then reopen this invitation while signed in to link your institutional record to your existing account and keep your learning history.</div><form onSubmit={(e) => p.submit(e, async () => { const f = new FormData(e.currentTarget); return redeemInstitutionalInvitation({ token: String(f.get('token')), identifier: String(f.get('identifier')), password: String(f.get('password')) }); })}><Field name="token" label="Invitation token" value={p.token} onChange={(e) => p.setToken(e.target.value)} required/><Field name="identifier" label="Admission Number or Tutor ID" required/><Field name="password" label="Create your password" type="password" minLength={10} autoComplete="new-password" required/><Feedback error={p.error} message={p.message}/><Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Verifying invitation...' : 'Verify and create account'}</Button></form></>; }

export function StaffInvitationSetup({ onComplete }: { onComplete: () => void }) {
  const [details,setDetails]=useState<{staffNumber:string;staffCategory:string;role:string;schoolCode:string;institutionName:string}|null>(null);
  const [password,setPassword]=useState('');
  const [confirmation,setConfirmation]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  useEffect(()=>{
    let active=true;
    void requireSupabase().functions.invoke('complete-institution-staff-invitation',{body:{action:'details'}})
      .then(({data,error:invokeError})=>{
        if(!active)return;
        if(invokeError||data?.error)throw new Error(data?.error??'Your staff invitation could not be loaded.');
        setDetails(data);
      }).catch((cause:unknown)=>{if(active)setError(cause instanceof Error?cause.message:'Your staff invitation could not be loaded.');});
    return ()=>{active=false;};
  },[]);
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);setError('');
    try{
      if(password.length<10)throw new Error('Use a password with at least 10 characters.');
      if(password!==confirmation)throw new Error('The passwords do not match.');
      const {error:passwordError}=await requireSupabase().auth.updateUser({password});
      if(passwordError)throw passwordError;
      const {data,error:activationError}=await requireSupabase().functions.invoke('complete-institution-staff-invitation',{body:{action:'activate'}});
      if(activationError||data?.error)throw new Error(data?.error??'Your staff access could not be activated.');
      onComplete();
    }catch(cause){setError(cause instanceof Error?cause.message:'Your staff account could not be completed.');}
    finally{setBusy(false);}
  };
  return <main className="identity-page"><header className="identity-brand"><div><b>Nightingale&apos;s Hub</b></div></header><div className="identity-card">
    <p className="identity-kicker">SCHOOL STAFF ACCOUNT</p><h1>Set your password</h1>
    {details&&<div className="callout"><b>{details.institutionName}</b><p>{details.staffCategory==='teaching'?'Teaching Staff':'Non-Teaching Staff'} · {details.role.replaceAll('_',' ')}</p><p>School code: <b>{details.schoolCode}</b></p><p>Staff number: <b>{details.staffNumber}</b></p></div>}
    <form onSubmit={(event)=>void submit(event)}><Field name="password" label="Create password" type="password" value={password} onChange={(event)=>setPassword(event.target.value)} minLength={10} autoComplete="new-password" required/><Field name="confirmPassword" label="Confirm password" type="password" value={confirmation} onChange={(event)=>setConfirmation(event.target.value)} minLength={10} autoComplete="new-password" required/><Feedback error={error} message=""/><Button variant="primary" type="submit" disabled={busy||!details}>{busy?'Activating account…':'Verify and activate account'}</Button></form>
  </div></main>;
}

export function LinkInstitutionInvitation({ session, onLinked }: { session: Session; onLinked: () => void }) {
  const [identifier, setIdentifier] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState('');
  const [token] = useState(() => new URLSearchParams(location.search).get('token') ?? '');
  useEffect(() => { if (new URLSearchParams(location.search).has('token')) history.replaceState({}, '', '/invitation'); }, []);
  const submit = async (event: FormEvent) => { event.preventDefault(); setBusy(true); setError(''); try { await linkIndependentAccount({ token, identifier }); onLinked(); } catch (cause) { setError(cause instanceof Error ? cause.message : 'This invitation cannot be linked to the current account.'); } finally { setBusy(false); } };
  return <main className="identity-page"><header className="identity-brand"><div><b>Nightingale&apos;s Hub</b></div></header><div className="identity-card"><p className="identity-kicker">LINK YOUR EXISTING ACCOUNT</p><h1>Join your institution</h1><p className="muted">You are signed in as {session.user.email}. Link your verified institutional student record to this account to keep your learning history together.</p><form onSubmit={(e) => void submit(e)}><Field name="identifier" label="Institution-issued Admission Number" required value={identifier} onChange={(e) => setIdentifier(e.target.value)}/><Feedback error={error} message=""/><Button variant="primary" type="submit" disabled={busy || !token}>{busy ? 'Linking account...' : 'Verify invitation and link account'}</Button></form><p className="identity-small">The account must be confirmed through its existing email session. This process cannot move an identifier from another claimed account.</p></div></main>;
}

function ForgotPassword(p: { busy: boolean; error: string; message: string; back: () => void; submit: (event: FormEvent, action: () => Promise<unknown>, success?: string) => void }) { return <><button className="text-button" onClick={p.back}>Back</button><h1>Reset your password</h1><p className="muted">We'll send a secure reset link to your account email.</p><form onSubmit={(e) => p.submit(e, async () => { const f = new FormData(e.currentTarget); await requestPasswordRecovery(String(f.get('email'))); }, 'If an account uses that email, a secure recovery link is on its way.') }><Field name="email" label="Email address" type="email" autoComplete="email" required/><Feedback error={p.error} message={p.message}/><Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Sending...' : 'Send reset link'}</Button></form></>; }

function ResetPassword(p: {
  busy: boolean;
  error: string;
  message: string;
  recoveryValid: boolean;
  go: (to: string) => void;
  submit: (event: FormEvent, action: () => Promise<unknown>, success?: string, nextRoute?: string) => void;
}) {
  if (!p.recoveryValid) {
    return <>
      <p className="identity-kicker">ACCOUNT RECOVERY</p>
      <h1>Recovery link unavailable</h1>
      <p className="muted">This recovery link is invalid, expired, or has already been used. Request a new link to continue.</p>
      <Feedback error={p.error} message={p.message}/>
      <Button variant="primary" type="button" onClick={() => p.go('/forgot-password')}>Request another reset link</Button>
      <button className="text-button" type="button" onClick={() => p.go('/login')}>Return to login</button>
    </>;
  }

  return <>
    <p className="identity-kicker">ACCOUNT RECOVERY</p>
    <h1>Choose a new password</h1>
    <form onSubmit={(e) => p.submit(e, async () => {
      const f = new FormData(e.currentTarget);
      const password = String(f.get('password') ?? '');
      const confirmation = String(f.get('confirmPassword') ?? '');
      if (password.length < 10) throw new Error('Your password must contain at least 10 characters.');
      if (password !== confirmation) throw new Error('The passwords do not match.');
      await updateRecoveredPassword(password);
      await signOut();
    }, 'Your password has been updated. Please log in using your new password.', '/login')}>
      <Field name="password" label="New password" type="password" minLength={10} autoComplete="new-password" required/>
      <Field name="confirmPassword" label="Confirm new password" type="password" minLength={10} autoComplete="new-password" required/>
      <Feedback error={p.error} message={p.message}/>
      <Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Updating...' : 'Save new password'}</Button>
    </form>
  </>;
}
function InstitutionRegistration(p: { back: () => void; busy: boolean; error: string; message: string; submit: (event: FormEvent, action: () => Promise<unknown>, success?: string) => void }) { return <><button className="text-button" onClick={p.back}>Back</button><p className="identity-kicker">INSTITUTION ONBOARDING</p><h1>Request institution registration</h1><p className="muted">Submission creates a pending application only. It does not grant administrator privileges or approve the institution.</p><form onSubmit={(e) => p.submit(e, async () => { const f = new FormData(e.currentTarget); return registerInstitutionApplicant({ institutionName: String(f.get('institutionName')), institutionType: String(f.get('institutionType')), location: String(f.get('location')), officialContact: String(f.get('officialContact')), applicantName: String(f.get('applicantName')), email: String(f.get('email')), password: String(f.get('password')) }); }, 'Verify your email to submit the institution for review. No administrator role has been granted.') }><Field name="institutionName" label="Institution name" required/><Field name="institutionType" label="Institution type" required/><Field name="location" label="Location" required/><Field name="officialContact" label="Official institution contact email" type="email" required/><Field name="applicantName" label="Your full name" required/><Field name="email" label="Your email address" type="email" autoComplete="email" required/><Field name="password" label="Create a password" type="password" minLength={10} autoComplete="new-password" required/><Feedback error={p.error} message={p.message}/><Button variant="primary" type="submit" disabled={p.busy}>{p.busy ? 'Submitting...' : 'Submit for verification'}</Button></form></>; }

function Field(props: { name: string; label: string; type?: string; autoComplete?: string; minLength?: number; required?: boolean; value?: string; onChange?: (event: React.ChangeEvent<HTMLInputElement>) => void }) { return <label className="field-label">{props.label}<input name={props.name} type={props.type ?? 'text'} autoComplete={props.autoComplete} minLength={props.minLength} required={props.required} value={props.value} onChange={props.onChange}/></label>; }
function Select(p: {
  name: string;
  label: string;
  options: Choice[];
  empty: string;
  value?: string;
  disabled?: boolean;
  onChange?: (event: React.ChangeEvent<HTMLSelectElement>) => void;
}) {
  return (
    <label className="field-label">
      {p.label}
      <select
        name={p.name}
        required
        value={p.value}
        onChange={p.onChange}
        disabled={p.disabled ?? !p.options.length}
      >
        <option value="">{p.empty || 'Choose one'}</option>
        {p.options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.name}
          </option>
        ))}
      </select>
    </label>
  );
}
function Feedback(p: { error: string; message: string }) { return <>{p.error && <div className="identity-error" role="alert">{p.error}</div>}{p.message && <div className="identity-success" role="status">{p.message}</div>}</>; }
