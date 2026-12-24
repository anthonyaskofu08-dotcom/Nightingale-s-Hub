import { useEffect, useState, type RefObject } from 'react';
import type { Portal, ScreenId, StudentPathway } from '../data/models';
import { requireSupabase } from '../services/supabase/client';

const portalNames: Record<Portal, string> = {
  student: 'Student Portal',
  lecturer: 'Lecturer Portal',
  admin: 'Institution Administrator',
  finance: 'Institution Finance',
  global_admin: 'Global Administrator',
};

type NotificationItem = {
  id: string;
  title: string;
  body: string;
  target_screen: string;
  created_at: string;
  read_at: string | null;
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
  displayName?: string;
  academicDetails?: string;
  onOverview: () => void;
  onNavigate: (screen: ScreenId) => void;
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
  displayName,
  academicDetails,
  onOverview,
  onNavigate,
}: Props) {
  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [notificationLoading, setNotificationLoading] = useState(false);

  useEffect(() => {
    if (portal !== 'student' || demoMode) return;
    let active = true;
    const load = async () => {
      setNotificationLoading(true);
      try {
        const { data, error } = await requireSupabase()
          .from('user_notifications')
          .select('id,title,body,target_screen,created_at,read_at')
          .order('created_at', { ascending: false })
          .limit(8);
        if (error) throw error;
        if (active) setNotifications((data ?? []) as NotificationItem[]);
      } catch {
        if (active) setNotifications([]);
      } finally {
        if (active) setNotificationLoading(false);
      }
    };
    void load();
    const refresh = window.setInterval(() => void load(), 30_000);
    return () => {
      active = false;
      window.clearInterval(refresh);
    };
  }, [portal, demoMode]);

  const openNotification = async (item: NotificationItem) => {
    if (!item.read_at) {
      const { error } = await requireSupabase().rpc('mark_user_notification_read', {
        p_notification_id: item.id,
      });
      if (error) return;
      setNotifications((current) => current.map((row) =>
        row.id === item.id ? { ...row, read_at: new Date().toISOString() } : row
      ));
    }
    onNavigate((item.target_screen === 'assignments' ? 'exams' : item.target_screen) as ScreenId);
  };

  const unreadCount = notifications.filter((item) => !item.read_at).length;

  return (
    <header className="topbar">
      <div className="topbar-left">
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
        <button type="button" className="overview-shortcut" onClick={onOverview}>
          Overview
        </button>
      </div>

      <div
        ref={titleRef}
        id="pageTitle"
        className="page-title"
        tabIndex={-1}
        aria-live="polite"
      >
        {title}
      </div>

      <div className="topbar-brand" aria-label="Nightingale's Hub">
        <span>Nightingale's Hub</span>
        <small>Learning with Ease</small>
      </div>

      <div className="topbar-controls">
        {demoMode ? (
          <>
            <label className="sr-only" htmlFor="portal-select">Choose portal</label>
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
            <button type="button" className="button topbar-logout" onClick={onLogout}>
              Exit
            </button>
          </>
        ) : (
          <details className="profile-menu">
            <summary className="profile-menu-trigger">
              <span className="profile-menu-avatar">
                {(displayName || 'S').trim().charAt(0).toUpperCase()}
              </span>
              <span className="profile-menu-label">My Profile</span>
            </summary>
            <div className="profile-menu-panel">
              <strong className="profile-menu-name">{displayName || 'My Account'}</strong>
              <p className="profile-menu-academic">
                {portal === 'student' ? (academicDetails || 'Loading profile...') : portalNames[portal]}
              </p>
              {portal === 'student' && (
                <>
                  <div className="profile-menu-actions">
                    <strong>Notifications{unreadCount ? ` (${unreadCount} unread)` : ''}</strong>
                    <button type="button" className="button" onClick={() => onNavigate('profile')}>
                      View full profile
                    </button>
                  </div>
                  <div className="profile-notification-list">
                    {notificationLoading && notifications.length === 0 ? (
                      <p className="muted">Loading notifications…</p>
                    ) : notifications.length === 0 ? (
                      <p className="muted">No recent notifications.</p>
                    ) : notifications.map((item) => (
                      <button
                        type="button"
                        className={`profile-notification${item.read_at ? '' : ' unread'}`}
                        key={item.id}
                        onClick={() => void openNotification(item)}
                      >
                        <strong>{item.title}</strong>
                        <span>{item.body}</span>
                        <small>{new Date(item.created_at).toLocaleString()}</small>
                      </button>
                    ))}
                  </div>
                  <button type="button" className="button" onClick={() => onNavigate('notifications')}>
                    View all notifications
                  </button>
                </>
              )}
              <button type="button" className="button profile-menu-logout" onClick={onLogout}>
                Log out
              </button>
            </div>
          </details>
        )}
      </div>
    </header>
  );
}
