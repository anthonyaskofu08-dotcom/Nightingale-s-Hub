import type { RefObject } from 'react';
import type { Portal, StudentPathway } from '../data/models';

const portalNames: Record<Portal, string> = {
  student: 'Student Portal',
  lecturer: 'Lecturer Portal',
  admin: 'Institution Administrator',
  global_admin: 'Global Administrator',
};

type Props = {
  portal: Portal;
  pathway: StudentPathway;
  title: string;
  titleRef: RefObject<HTMLDivElement | null>;
  menuOpen: boolean;
  menuButtonRef: RefObject<HTMLButtonElement | null>;
  onMenuToggle: () => void;
  onPortalChange: (portal: Portal) => void;
  onPathwayChange: (pathway: StudentPathway) => void;
  demoMode: boolean;
  onLogout: () => void;
};

export function Topbar({
  portal,
  pathway,
  title,
  titleRef,
  menuOpen,
  menuButtonRef,
  onMenuToggle,
  onPortalChange,
  onPathwayChange,
  demoMode,
  onLogout,
}: Props) {
  return (
    <header className="topbar">
      <button
        ref={menuButtonRef}
        className="menu-button"
        type="button"
        aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
        aria-controls="sidebar"
        aria-expanded={menuOpen}
        onClick={onMenuToggle}
      >
        {menuOpen ? 'Close' : 'Menu'}
      </button>

      <div
        ref={titleRef}
        id="pageTitle"
        className="page-title"
        tabIndex={-1}
        aria-live="polite"
      >
        {title}
      </div>

      <div className="topbar-controls">
        {demoMode ? (
          <>
            <label className="sr-only" htmlFor="portal-select">Choose demonstration portal</label>
            <select
              id="portal-select"
              value={portal}
              onChange={(event) => onPortalChange(event.target.value as Portal)}
            >
              {(Object.keys(portalNames) as Portal[]).map((id) => (
                <option key={id} value={id}>{portalNames[id]}</option>
              ))}
            </select>

            {portal === 'student' && (
              <>
                <label className="sr-only" htmlFor="pathway-select">Choose student experience</label>
                <select
                  id="pathway-select"
                  value={pathway}
                  onChange={(event) => onPathwayChange(event.target.value as StudentPathway)}
                >
                  <option value="independent">Independent Student</option>
                  <option value="institutional">Institutional Student</option>
                </select>
              </>
            )}
          </>
        ) : (
          <span className="authenticated-chip">Signed in</span>
        )}

        <button type="button" className="button topbar-logout" onClick={onLogout}>
          {demoMode ? 'Exit demo' : 'Log out'}
        </button>
      </div>
    </header>
  );
}
