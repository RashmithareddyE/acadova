import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './Brand';

export default function MobileDrawer() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [isOpen, setIsOpen] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [showSettings, setShowSettings] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [target, setTarget] = useState('75');

  useEffect(() => {
    function handleOpen() {
      setIsOpen(true);
    }
    function handleClose() {
      setIsOpen(false);
    }
    window.addEventListener('acadova:open-drawer', handleOpen);
    window.addEventListener('acadova:close-drawer', handleClose);
    return () => {
      window.removeEventListener('acadova:open-drawer', handleOpen);
      window.removeEventListener('acadova:close-drawer', handleClose);
    };
  }, []);

  // Auto-close drawer on route change
  useEffect(() => {
    setIsOpen(false);
  }, [location.pathname]);

  if (!user) return null;

  const currentPath = location.pathname;

  async function handleLogout() {
    setLoggingOut(true);
    try {
      setIsOpen(false);
      await logout();
    } finally {
      setLoggingOut(false);
    }
  }

  const navMenuItems = [
    {
      to: '/dashboard',
      label: 'Dashboard',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      ),
    },
    {
      to: '/subjects',
      label: 'Subjects',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1-2.5-2.5Z" />
          <path d="M6 6h10" />
          <path d="M6 10h10" />
        </svg>
      ),
    },
    {
      to: '/attendance',
      label: 'Attendance',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20v-6M6 20V10M18 20V4" />
        </svg>
      ),
    },
    {
      to: '/timetable',
      label: 'Timetable',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
          <line x1="16" x2="16" y1="2" y2="6" />
          <line x1="8" x2="8" y1="2" y2="6" />
          <line x1="3" x2="21" y1="10" y2="10" />
        </svg>
      ),
    },
    {
      to: '/calendar',
      label: 'Academic Calendar',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
          <path d="M16 2v4M8 2v4M3 10h18" />
          <path d="m9 16 2 2 4-4" />
        </svg>
      ),
    },
    {
      to: '/organizer',
      label: 'Assignments',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 11 3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      ),
    },
    {
      to: '/notes',
      label: 'Personal Notes',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M15.5 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8.5L15.5 3Z" />
          <path d="M15 3v6h6" />
          <path d="M9 13h6" />
          <path d="M9 17h4" />
        </svg>
      ),
    },
    {
      to: '/exams',
      label: 'Exams',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="16" y1="13" x2="8" y2="13" />
          <line x1="16" y1="17" x2="8" y2="17" />
          <polyline points="10 9 9 9 8 9" />
        </svg>
      ),
    },
    {
      to: '/syllabus',
      label: 'Syllabus',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M22 10v6M2 10l10-5 10 5-10 5z" />
          <path d="M6 12v5c3 3 9 3 12 0v-5" />
        </svg>
      ),
    },
    {
      to: '/study-planner',
      label: 'Study Planner',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="12" cy="12" r="10" />
          <polyline points="12 6 12 12 16 14" />
        </svg>
      ),
    },
    {
      to: '/copilot',
      label: 'AI Academic Copilot',
      icon: (
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2a2 2 0 0 1 2 2v2a2 2 0 0 1-2 2 2 2 0 0 1-2-2V4a2 2 0 0 1 2-2z" />
          <rect width="18" height="12" x="3" y="8" rx="3" />
          <circle cx="8" cy="14" r="1" />
          <circle cx="16" cy="14" r="1" />
          <path d="M9 17h6" />
        </svg>
      ),
    },
  ];

  return (
    <>
      {/* Side Navigation Drawer Overlay */}
      {isOpen && (
        <div
          className="mobile-drawer-overlay"
          onClick={() => setIsOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Slide-out Navigation Drawer */}
      <aside
        className={`mobile-drawer ${isOpen ? 'mobile-drawer--open' : ''}`}
        aria-label="Navigation drawer"
        aria-hidden={!isOpen}
      >
        {/* Drawer Header with Student Profile */}
        <div className="mobile-drawer__header">
          <div className="mobile-drawer__brand">
            <BrandMark size={28} />
            <span className="mobile-drawer__app-name">Acadova</span>
          </div>

          <div className="mobile-drawer__student">
            <div className="mobile-drawer__avatar">
              {(user.name || user.email || 'A').charAt(0).toUpperCase()}
            </div>
            <div className="mobile-drawer__info">
              <strong>{user.name || 'Acadova Student'}</strong>
              <span>{user.email}</span>
            </div>
          </div>

          <button
            type="button"
            className="mobile-drawer__close"
            onClick={() => setIsOpen(false)}
            aria-label="Close navigation drawer"
          >
            ✕
          </button>
        </div>

        {/* Drawer Navigation Links */}
        <nav className="mobile-drawer__nav">
          <ul className="mobile-drawer__list">
            {navMenuItems.map((item, idx) => {
              const active = currentPath === item.to;
              return (
                <li key={`${item.to}-${idx}`}>
                  <Link
                    to={item.to}
                    className={`mobile-drawer__link ${active ? 'mobile-drawer__link--active' : ''}`}
                    onClick={() => setIsOpen(false)}
                  >
                    <span className="mobile-drawer__link-icon">{item.icon}</span>
                    <span className="mobile-drawer__link-label">{item.label}</span>
                    {active && <span className="mobile-drawer__link-dot" aria-hidden="true" />}
                  </Link>
                </li>
              );
            })}
          </ul>

          <div className="mobile-drawer__divider" />

          {/* Profile, Settings & Logout */}
          <ul className="mobile-drawer__list">
            <li>
              <button
                type="button"
                className="mobile-drawer__link"
                onClick={() => {
                  setShowProfile(true);
                  setIsOpen(false);
                }}
              >
                <span className="mobile-drawer__link-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </span>
                <span className="mobile-drawer__link-label">Profile</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="mobile-drawer__link"
                onClick={() => {
                  setShowSettings(true);
                  setIsOpen(false);
                }}
              >
                <span className="mobile-drawer__link-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <circle cx="12" cy="12" r="3" />
                    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1 0 2.83 2 2 0 0 1-2.83 0l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-2 2 2 2 0 0 1-2-2v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83 0 2 2 0 0 1 0-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1-2-2 2 2 0 0 1 2-2h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 0-2.83 2 2 0 0 1 2.83 0l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 2-2 2 2 0 0 1 2 2v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 0 2 2 0 0 1 0 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 2 2 2 2 0 0 1-2 2h-.09a1.65 1.65 0 0 0-1.51 1z" />
                  </svg>
                </span>
                <span className="mobile-drawer__link-label">Settings</span>
              </button>
            </li>
            <li>
              <button
                type="button"
                className="mobile-drawer__link mobile-drawer__link--danger"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                <span className="mobile-drawer__link-icon">
                  <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                    <polyline points="16 17 21 12 16 7" />
                    <line x1="21" y1="12" x2="9" y2="12" />
                  </svg>
                </span>
                <span className="mobile-drawer__link-label">{loggingOut ? 'Logging out…' : 'Logout'}</span>
              </button>
            </li>
          </ul>
        </nav>

        {/* Drawer Footer */}
        <div className="mobile-drawer__footer">
          <small>Acadova Mobile v2.0 • Android Edition</small>
        </div>
      </aside>

      {/* Profile Dialog */}
      {showProfile && (
        <div className="mobile-modal-overlay" onClick={() => setShowProfile(false)}>
          <div className="mobile-modal card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="mobile-modal__header">
              <h3>Student Profile</h3>
              <button type="button" className="mobile-modal__close" onClick={() => setShowProfile(false)}>✕</button>
            </div>
            <div className="mobile-profile-card">
              <div className="mobile-profile-avatar">{(user.name || user.email || 'A').charAt(0).toUpperCase()}</div>
              <h4>{user.name || 'Acadova Student'}</h4>
              <p>{user.email}</p>
            </div>
            <div className="mobile-profile-details">
              <div className="profile-detail-row"><span>Institution:</span><strong>DSCE (Dayananda Sagar)</strong></div>
              <div className="profile-detail-row"><span>Program:</span><strong>Computer Science & Eng.</strong></div>
              <div className="profile-detail-row"><span>Academic Year:</span><strong>2026–2027</strong></div>
              <div className="profile-detail-row"><span>Account Status:</span><span className="badge badge--valid">Active</span></div>
            </div>
            <button type="button" className="btn btn--primary btn--block" onClick={() => setShowProfile(false)}>
              Done
            </button>
          </div>
        </div>
      )}

      {/* Settings Dialog */}
      {showSettings && (
        <div className="mobile-modal-overlay" onClick={() => setShowSettings(false)}>
          <div className="mobile-modal card" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
            <div className="mobile-modal__header">
              <h3>App Settings</h3>
              <button type="button" className="mobile-modal__close" onClick={() => setShowSettings(false)}>✕</button>
            </div>
            <div className="mobile-settings-form">
              <label>
                Required Attendance Target
                <select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="75">75% (VTU Standard)</option>
                  <option value="80">80% (Recommended Target)</option>
                  <option value="85">85% (High Safety Margin)</option>
                </select>
              </label>
              <div className="settings-info-box">
                <small><strong>Theme:</strong> Adaptive Android Material 3</small>
                <small><strong>App Version:</strong> 2.0.4-android</small>
                <small><strong>Storage:</strong> Offline Draft Sync Active</small>
              </div>
            </div>
            <button type="button" className="btn btn--primary btn--block" onClick={() => setShowSettings(false)}>
              Save Preferences
            </button>
          </div>
        </div>
      )}
    </>
  );
}
