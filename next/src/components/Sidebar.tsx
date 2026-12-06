
import type { Portal, ScreenId } from '../data/models';

type Props = {
  portal: Portal;
  activeScreen: ScreenId;
  isOpen: boolean;
  mobile: boolean;
  onNavigate: (screen: ScreenId) => void;
  onClose: () => void;
  authenticated?: boolean;
  displayName?: string;
};

export const navigation: Record<
  Portal,
  { label: string; items: [ScreenId, string][] }
> = {
  student: {
    label: 'STUDENT LEARNING',
    items: [
      ['overview', 'Overview'],
      ['catalogue', 'Nursing Catalogue'],
      ['exams', 'Examination Centre'],
      ['case-studies', 'Clinical Case Studies'],
      ['research', 'Assignment Research'],
      ['ai-tutor', 'AI Nursing Tutor'],
      ['publications', 'Nightingale Publications'],
      ['shorts', 'Nightingale Shorts'],
      ['progress', 'Progress Centre'],
      ['saved', 'Saved Resources'],
      ['materials', 'My Study Materials'],
      ['workspace', 'Academic Workspace'],
      ['activity', 'Learning Activity'],
      ['notifications', 'Notifications'],
      ['subscription', 'Subscription'],
      ['profile', 'My Profile'],
    ],
  },

  lecturer: {
    label: 'TEACHING WORKSPACE',
    items: [
      ['overview', 'Overview'],
      ['subjects', 'My Subjects'],
      ['resources', 'Learning Resources'],
      ['upload', 'Educational Materials'],
      ['question-bank', 'Question Banks'],
      ['assessment-prep', 'Examination Preparation'],
      ['assignment-support', 'Assignment Support'],
      ['shorts', 'Nightingale Shorts'],
      ['students-activity', 'Student Activity'],
      ['teaching-history', 'Activity History'],
      ['notifications', 'Notifications'],
      ['profile', 'My Profile'],
    ],
  },

  admin: {
    label: 'INSTITUTION ADMIN',
    items: [
      ['overview', 'Overview'],
      ['profile', 'Institution Profile'],
      ['programmes', 'Programmes'],
      ['academics', 'Learning Levels'],
      ['academic-years', 'Academic Years'],
      ['intakes', 'Intakes'],
      ['students', 'Students'],
      ['lecturers', 'Lecturers & Tutors'],
      ['records', 'Official Records'],
      ['invitations', 'Invitations'],
      ['codes', 'Access Codes'],
      ['institution-analytics', 'Institution Analytics'],
      ['announcements', 'Announcements'],
      ['institution-subscription', 'Subscription & Payments'],
    ],
  },

  global_admin: {
    label: 'PLATFORM GOVERNANCE',
    items: [
      ['overview', 'Platform Overview'],
      ['users', 'User Management'],
      ['institutions', 'Institutions'],
      ['registrations', 'Institution Review'],
      ['catalogue-admin', 'Academic Catalogue'],
      ['content-management', 'Content Management'],
      ['knowledge-engine', 'Knowledge Engine'],
      ['platform-analytics', 'Platform Analytics'],
      ['audit-log', 'Audit Log'],
      ['system-activity', 'Administrator Activity'],
      ['announcements-admin', 'Announcements'],
      ['support', 'Support & Cases'],
      ['recovery-cases', 'Exceptional Recovery'],
      ['settings', 'System Configuration'],
    ],
  },
};

const accountDefaults: Record<
  Portal,
  { initials: string; name: string; role: string }
> = {
  student: {
    initials: 'ST',
    name: 'Student account',
    role: 'Student',
  },
  lecturer: {
    initials: 'TU',
    name: 'Teaching account',
    role: 'Lecturer or tutor',
  },
  admin: {
    initials: 'IA',
    name: 'Institution account',
    role: 'Institution administrator',
  },
  global_admin: {
    initials: 'GA',
    name: 'Platform account',
    role: 'Global administrator',
  },
};

export function Sidebar({
  portal,
  activeScreen,
  isOpen,
  mobile,
  onNavigate,
  onClose,
  authenticated = false,
  displayName,
}: Props) {
  const menu = navigation[portal];
  const fallback = accountDefaults[portal];

  const name = authenticated
    ? displayName || 'My account'
    : fallback.name;

  const initials = authenticated
    ? name
        .split(/\s+/)
        .slice(0, 2)
        .map((word) => word[0])
        .join('')
        .toUpperCase()
    : fallback.initials;

  const role = authenticated
    ? {
        student: 'Student',
        lecturer: 'Lecturer or tutor',
        admin: 'Institution administrator',
        global_admin: 'Global administrator',
      }[portal]
    : fallback.role;

  return (
    <>
      <aside
        className={`sidebar${isOpen ? ' open' : ''}`}
        aria-label={`${menu.label.toLowerCase()} navigation`}
        id="sidebar"
        aria-hidden={mobile && !isOpen}
        inert={mobile && !isOpen}
      >
        <div className="brand">
          <div className="brand-copy">
            <h2>Nightingale&apos;s Hub</h2>
          </div>

          <button
            className="close-menu"
            type="button"
            aria-label="Close navigation"
            onClick={onClose}
          >Close</button>
        </div>

        <nav aria-label="Portal pages">
          {menu.items.map(([id, label], index) => {
            const active =
              activeScreen === id ||
              (activeScreen === 'learning' && id === 'catalogue');
            const section = sectionFor(portal, id);
            const previousSection = index > 0
              ? sectionFor(portal, menu.items[index - 1][0])
              : '';

            return (
              <div className="nav-item" key={id}>
                {section !== previousSection && <span className="nav-section">{section}</span>}
                <button
                  type="button"
                  className={`nav${active ? ' active' : ''}`}
                  aria-current={active ? 'page' : undefined}
                  onClick={() => {
                    onNavigate(id);
                    onClose();
                  }}
                >{label}</button>
              </div>
            );
          })}
        </nav>

        <div className="sidebar-bottom">
          <div className="profile">
            <div className="avatar">{initials}</div>

            <div className="profile-copy">
              <strong>{name}</strong>
              <small>{role}</small>
            </div>
          </div>
        </div>
      </aside>

      {mobile && (
        <button
          className={`sidebar-backdrop${isOpen ? ' active' : ''}`}
          type="button"
          aria-label="Close navigation"
          tabIndex={isOpen ? 0 : -1}
          onClick={onClose}
        />
      )}
    </>
  );
}

function sectionFor(portal: Portal, id: ScreenId) {
  if (id === 'overview') return 'HOME';
  if (id === 'profile') return 'ACCOUNT';

  if (portal === 'student') {
    return ['workspace', 'activity', 'progress', 'notifications', 'subscription'].includes(id)
      ? 'MY LEARNING'
      : 'LEARNING RESOURCES';
  }

  if (portal === 'lecturer') {
    return ['students-activity', 'teaching-history', 'notifications'].includes(id)
      ? 'ACTIVITY'
      : 'TEACHING';
  }

  if (portal === 'admin') {
    return ['students', 'lecturers', 'records', 'invitations', 'codes'].includes(id)
      ? 'PEOPLE AND RECORDS'
      : ['institution-analytics', 'announcements', 'institution-subscription'].includes(id)
        ? 'INSTITUTION'
        : 'ACADEMIC SETUP';
  }

  return ['catalogue-admin', 'content-management', 'knowledge-engine'].includes(id)
    ? 'CONTENT'
    : ['platform-analytics', 'audit-log', 'system-activity', 'announcements-admin', 'support', 'recovery-cases', 'settings'].includes(id)
      ? 'GOVERNANCE'
      : 'ACCESS';
}

