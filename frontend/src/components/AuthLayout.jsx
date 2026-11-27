import { Link, useLocation } from 'react-router-dom';
import Brand from './Brand';

export default function AuthLayout({ title, subtitle, children, footer }) {
  const location = useLocation();
  const isLogin = location.pathname === '/login';

  return (
    <div className="auth">
      <aside className="auth__aside">
        <Brand onDark />
        <div className="auth__pitch">
          <h2>Attendance, exams and deadlines in one place.</h2>
          <p>Acadova keeps your academic life organised so you always know what to do next.</p>
        </div>
      </aside>
      <main className="auth__main">
        <div className="auth__mobile-brand">
          <Brand />
          <span className="auth__mobile-tagline">Student Academic Management</span>
        </div>
        <div className="auth__card">
          <div className="auth__tabs" role="tablist" aria-label="Authentication tabs">
            <Link
              to="/login"
              className={`auth__tab ${isLogin ? 'auth__tab--active' : ''}`}
              role="tab"
              aria-selected={isLogin}
            >
              Log in
            </Link>
            <Link
              to="/register"
              className={`auth__tab ${!isLogin ? 'auth__tab--active' : ''}`}
              role="tab"
              aria-selected={!isLogin}
            >
              Create account
            </Link>
          </div>
          <h1>{title}</h1>
          <p className="auth__subtitle">{subtitle}</p>
          {children}
          <p className="auth__footer">{footer}</p>
        </div>
      </main>
    </div>
  );
}
