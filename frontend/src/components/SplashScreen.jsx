import { useEffect, useState } from 'react';
import { BrandMark } from './Brand';

export default function SplashScreen() {
  const [show, setShow] = useState(() => {
    try {
      return !sessionStorage.getItem('acadova_splash_seen');
    } catch {
      return false;
    }
  });
  const [fading, setFading] = useState(false);

  useEffect(() => {
    if (!show) return;

    // Automatic fade out after 1.8 seconds
    const timer = setTimeout(() => {
      setFading(true);
      const closeTimer = setTimeout(() => {
        try {
          sessionStorage.setItem('acadova_splash_seen', 'true');
        } catch {}
        setShow(false);
      }, 350);
      return () => clearTimeout(closeTimer);
    }, 1800);

    return () => clearTimeout(timer);
  }, [show]);

  if (!show) return null;

  function dismiss() {
    setFading(true);
    setTimeout(() => {
      try {
        sessionStorage.setItem('acadova_splash_seen', 'true');
      } catch {}
      setShow(false);
    }, 200);
  }

  return (
    <aside
      className={`app-splash-screen ${fading ? 'app-splash-screen--fade' : ''}`}
      onClick={dismiss}
      role="banner"
      aria-label="Acadova splash screen"
    >
      <div className="app-splash-screen__content">
        <div className="app-splash-screen__logo-wrap">
          <BrandMark size={76} />
        </div>
        <h1 className="app-splash-screen__title">Acadova</h1>
        <p className="app-splash-screen__tagline">Your Academics. Your Progress. Your Future.</p>
        <div className="app-splash-screen__loader" aria-hidden="true">
          <div className="app-splash-screen__progress" />
        </div>
        <small className="app-splash-screen__hint">Tap anywhere to continue</small>
      </div>
    </aside>
  );
}
