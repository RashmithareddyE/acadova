import { useEffect, useState } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';

export default function MobileBottomNav() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);

  // Ensure bottom sheet never remains open across route transitions (including browser back/forward).
  useEffect(() => {
    setSheetOpen(false);
  }, [location.pathname]);

  if (!user) return null;

  const pathname = location.pathname;

  const isMoreActive = [
    '/subjects',
    '/calendar',
    '/exams',
    '/syllabus',
    '/study-planner',
    '/notes',
    '/copilot',
  ].some((path) => pathname.startsWith(path));

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setSheetOpen(false);
    } finally {
      setLoggingOut(false);
    }
  }

  const navItems = [
    {
      to: '/dashboard',
      label: 'Home',
      active: pathname === '/dashboard' && !sheetOpen,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
          <polyline points="9 22 9 12 15 12 15 22" />
        </svg>
      ),
    },
    {
      to: '/attendance',
      label: 'Attendance',
      active: pathname.startsWith('/attendance') && !sheetOpen,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 20v-6M6 20V10M18 20V4" />
        </svg>
      ),
    },
    {
      to: '/timetable',
      label: 'Timetable',
      active: pathname.startsWith('/timetable') && !sheetOpen,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect width="18" height="18" x="3" y="4" rx="2" ry="2" />
          <line x1="16" x2="16" y1="2" y2="6" />
          <line x1="8" x2="8" y1="2" y2="6" />
          <line x1="3" x2="21" y1="10" y2="10" />
          <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
        </svg>
      ),
    },
    {
      to: '/organizer',
      label: 'Tasks',
      active: pathname.startsWith('/organizer') && !sheetOpen,
      icon: (
        <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m9 11 3 3L22 4" />
          <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
        </svg>
      ),
    },
  ];

  const moreLinks = [
    {
      to: '/subjects',
      label: 'Subjects',
      desc: 'Courses & credits',
      icon: '📚',
    },
    {
      to: '/calendar',
      label: 'Calendar',
      desc: 'Holidays & working days',
      icon: '📅',
    },
    {
      to: '/exams',
      label: 'Exams',
      desc: 'Schedules & venues',
      icon: '📝',
    },
    {
      to: '/syllabus',
      label: 'Syllabus',
      desc: 'Units & topic tracker',
      icon: '📖',
    },
    {
      to: '/study-planner',
      label: 'Study Planner',
      desc: 'Dated study sessions',
      icon: '⏱️',
    },
    {
      to: '/notes',
      label: 'Personal Notes',
      desc: 'Lecture notes & formulas',
      icon: '🗒️',
    },
    {
      to: '/copilot',
      label: 'Academic Copilot',
      desc: 'AI questions & stats',
      icon: '🤖',
    },
  ];

  return (
    <>
      {/* Mobile Bottom Navigation Bar */}
      <nav className="mobile-bottom-nav" aria-label="Mobile Navigation">
        {navItems.map((item) => (
          <Link
            key={item.to}
            to={item.to}
            className={`mobile-nav-item ${item.active ? 'mobile-nav-item--active' : ''}`}
            onClick={() => setSheetOpen(false)}
            aria-current={item.active ? 'page' : undefined}
          >
            <span className="mobile-nav-icon">{item.icon}</span>
            <span className="mobile-nav-label">{item.label}</span>
          </Link>
        ))}

        {/* More / Menu Drawer Toggle */}
        <button
          type="button"
          className={`mobile-nav-item ${sheetOpen || isMoreActive ? 'mobile-nav-item--active' : ''}`}
          onClick={() => setSheetOpen((prev) => !prev)}
          aria-expanded={sheetOpen}
          aria-label="More navigation and profile"
        >
          <span className="mobile-nav-icon">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="1" />
              <circle cx="12" cy="5" r="1" />
              <circle cx="12" cy="19" r="1" />
            </svg>
          </span>
          <span className="mobile-nav-label">More</span>
        </button>
      </nav>

      {/* Android-Style Bottom Sheet Drawer */}
      {sheetOpen && (
        <div className="mobile-sheet-overlay" onClick={() => setSheetOpen(false)}>
          <div
            className="mobile-sheet"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-label="More navigation options"
          >
            <div className="mobile-sheet__handle" />

            <div className="mobile-sheet__user">
              <div className="mobile-sheet__avatar">
                {(user.name || user.email || 'A').charAt(0).toUpperCase()}
              </div>
              <div className="mobile-sheet__user-info">
                <strong>{user.name || 'Acadova Student'}</strong>
                <span>{user.email}</span>
              </div>
              <button
                type="button"
                className="mobile-sheet__close"
                onClick={() => setSheetOpen(false)}
                aria-label="Close menu"
              >
                ✕
              </button>
            </div>

            <div className="mobile-sheet__grid">
              {moreLinks.map((link) => (
                <Link
                  key={link.to}
                  to={link.to}
                  className={`mobile-sheet__card ${pathname.startsWith(link.to) ? 'mobile-sheet__card--active' : ''}`}
                  onClick={() => setSheetOpen(false)}
                >
                  <span className="mobile-sheet__card-icon">{link.icon}</span>
                  <div className="mobile-sheet__card-text">
                    <strong>{link.label}</strong>
                    <small>{link.desc}</small>
                  </div>
                </Link>
              ))}
            </div>

            <div className="mobile-sheet__footer">
              <button
                type="button"
                className="btn btn--ghost mobile-sheet__logout"
                onClick={handleLogout}
                disabled={loggingOut}
              >
                {loggingOut ? 'Logging out…' : 'Log out of Acadova'}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
