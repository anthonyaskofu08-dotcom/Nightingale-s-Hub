
import type { Portal, ScreenId } from '../data/models';
import { getStaffAccessAllowedScreens, staffAccessProfileLabels, type StaffAccessProfile } from '../data/institutionStaffAccess';

type Props = {
  portal: Portal;
  activeScreen: ScreenId;
  isOpen: boolean;
  mobile: boolean;
  onNavigate: (screen: ScreenId) => void;
  onClose: () => void;
  authenticated?: boolean;
  displayName?: string;
  staffAccessProfiles?: StaffAccessProfile[];
};

export const navigation: Record<
  Portal,
  { label: string; items: [ScreenId, string][] }
> = {
  student: {
    label: 'STUDENT LEARNING',
    items: [
      ['overview', 'Overview'],
      ['catalogue', 'Library'],
      ['shorts', 'Shorts'],
      ['exams', 'Examination Centre'],
      ['research', 'Assignment Research'],
      ['progress', 'Progress Centre'],
      ['materials', 'My Study Materials'],
      ['timetable', 'Timetable and Classroom'],
      ['fee-structure', 'School Fee Structure'],
      ['subscription', 'My Subscription'],
    ],
  },

  lecturer: {
    label: 'TEACHING WORKSPACE',
    items: [
      ['overview', 'Overview'],
      ['subjects', 'My Teaching Units'],
      ['students-activity', 'My Class Register'],
      ['student-records', 'Student Academic Records'],
      ['assessment-prep', 'Examinations'],
      ['timetable', 'My Classes and Meetings'],
      ['catalogue', 'Library'],
      ['resources', 'Teaching Materials'],
      ['assignment-support', 'Assignments'],
      ['shorts', 'Shorts'],
      ['subscription', 'My Subscription'],
      ['staff-reports', 'Institutional Reports'],
      ['profile', 'My Profile'],
    ],
  },

  admin: {
    label: 'INSTITUTION ADMINISTRATION',
    items: [
      ['overview', 'Overview'],
      ['results-oversight', 'Academic Results'],
      ['staff-reports', 'Institutional Reports'],
      ['programmes', 'Programmes'],
      ['academics', 'Academic Setup'],
      ['students', 'Student Directory'],
      ['lecturers', 'Staff'],
      ['assessment-prep', 'Examinations'],
      ['assignment-support', 'Assignments'],
      ['timetable', 'Timetable and Classroom'],
      ['hostels', 'Hostel Management'],
      ['finance', 'Finance'],
      ['records', 'Registers and Imports'],
      ['invitations', 'Account Invitations'],
      ['profile', 'Institution Profile'],
    ],
  },

  finance: {
    label: 'INSTITUTION FINANCE',
    items: [
      ['finance', 'Finance Overview'],
      ['fee-structure', 'School Fee Structure'],
      ['staff-reports', 'Institutional Reports'],
    ],
  },

  global_admin: {
    label: 'GLOBAL ADMINISTRATION',
    items: [
      ['users', 'Account Management'],
      ['institutions', 'Institution Management'],
      ['content-management', 'Content Management'],
      ['platform-analytics', 'Registered Users'],
      ['finance', 'Payments'],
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
    role: 'Tutor',
  },
  admin: {
    initials: 'IA',
    name: 'Institution account',
    role: 'Institution administrator',
  },
  finance: {
    initials: 'FI',
    name: 'Finance account',
    role: 'Institution finance officer',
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
  staffAccessProfiles = [],
}: Props) {
  const menu = navigation[portal];
  const staffScreens = getStaffAccessAllowedScreens(staffAccessProfiles);
  const candidateItems = portal === 'admin'
    ? [
        ...menu.items.filter(([id]) => id !== 'finance' || staffScreens.has('finance')),
        ...(staffScreens.has('fee-structure') ? [['fee-structure', 'School Fee Structure'] as [ScreenId, string]] : []),
        ...(staffAccessProfiles.includes('independent_lecturer') || staffAccessProfiles.includes('institution_lecturer') ? navigation.lecturer.items : []),
      ]
    : menu.items;
  const restrictedProfiles = staffAccessProfiles.filter((profile) => profile !== 'independent_lecturer' && profile !== 'institution_lecturer');
  const uniqueItems = candidateItems.filter(([id], index, items) =>
    items.findIndex(([candidate]) => candidate === id) === index
  );
  const visibleItems = portal === 'lecturer'
    ? staffAccessProfiles.includes('institution_lecturer')
      ? uniqueItems.filter(([id]) => staffScreens.has(id))
      : uniqueItems.filter(([id]) => !['students-activity','student-records','staff-reports'].includes(id))
    : portal === 'admin' && restrictedProfiles.length > 0
      ? uniqueItems.filter(([id]) => staffScreens.has(id))
      : uniqueItems;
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

  const role = authenticated && portal === 'admin' && staffAccessProfiles.length > 0
    ? `${restrictedProfiles.length === 0 ? 'Institution administrator · ' : ''}${staffAccessProfiles.map((profile) => staffAccessProfileLabels[profile as keyof typeof staffAccessProfileLabels]).filter(Boolean).join(' · ')}`
    : authenticated
      ? {
          student: 'Student',
          lecturer: 'Tutor',
          admin: 'Institution administrator',
          finance: 'Institution finance officer',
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
          {visibleItems.map(([id, label], index) => {
            const active =
              activeScreen === id ||
              (activeScreen === 'learning' && id === 'catalogue');
            const section = sectionFor(portal, id);
            const previousSection = index > 0
              ? sectionFor(portal, visibleItems[index - 1][0])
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
    return ['students-activity', 'notifications'].includes(id)
      ? 'CLASS AND ACCOUNT ACTIVITY'
      : 'TEACHING';
  }

  if (portal === 'admin') {
    return ['students', 'lecturers', 'records', 'invitations'].includes(id)
      ? 'PEOPLE AND ACCESS'
      : ['timetable', 'hostels', 'finance', 'fee-structure', 'profile'].includes(id)
        ? 'SCHOOL OPERATIONS'
        : ['announcements', 'notifications'].includes(id)
        ? 'STUDENT AND STAFF COMMUNICATION'
        : ['profile', 'finance'].includes(id)
        ? 'INSTITUTION OPERATIONS'
        : 'ACADEMIC SETUP';
  }

  if (portal === 'global_admin') return 'PLATFORM MANAGEMENT';

  return 'NAVIGATION';
}
