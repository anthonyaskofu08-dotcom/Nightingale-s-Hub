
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
      ['library-admin', 'Global Academic Library'],
      ['knowledge-engine', 'Knowledge Engine'],
      ['resource-review', 'Resource Approval'],
      ['moderation', 'Content Moderation'],
      ['publications-admin', 'Nightingale Publications'],
      ['shorts-admin', 'Nightingale Shorts'],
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
          <div className="logo" aria-hidden="true">
            ✚
          </div>

          <div className="brand-copy">
            <h2>Nightingale&apos;s Hub</h2>
            <small>Learning with Ease.</small>
          </div>

          <button
            className="close-menu"
            type="button"
            aria-label="Close navigation"
            onClick={onClose}
          >
            ×
          </button>
        </div>

        <p className="nav-label">{menu.label}</p>

        <nav aria-label="Portal pages">
          {menu.items.map(([id, label]) => {
            const active =
              activeScreen === id ||
              (activeScreen === 'learning' && id === 'catalogue');

            return (
              <button
                type="button"
                key={id}
                className={`nav${active ? ' active' : ''}`}
                aria-current={active ? 'page' : undefined}
                onClick={() => {
                  onNavigate(id);
                  onClose();
                }}
              >
                <span className="nav-icon" aria-hidden="true">
                  {iconFor(id)}
                </span>
                {label}
              </button>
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

function iconFor(id: ScreenId) {
  const icons: Partial<Record<ScreenId, string>> = {
    overview: '⌂',
    catalogue: '▤',
    saved: '☆',
    materials: '▧',
    workspace: '▦',
    activity: '◷',
    profile: '◉',
    subjects: '▧',
    resources: '▤',
    upload: '↑',
    'students-activity': '◷',
    programmes: '▦',
    students: '♙',
    lecturers: '♧',
    codes: '⌑',
    academics: '▧',
  };

  return icons[id] ?? '•';
}
