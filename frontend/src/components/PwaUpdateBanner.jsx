import { useEffect, useRef, useState } from 'react';
import { registerSW } from 'virtual:pwa-register';

export default function PwaUpdateBanner() {
  const [needRefresh, setNeedRefresh] = useState(false);
  const updateFnRef = useRef(null);

  useEffect(() => {
    let registrationRef = null;
    let intervalId = null;

    const updateSW = registerSW({
      immediate: true,
      onNeedReload() {
        setNeedRefresh(true);
      },
      onRegisteredSW(_swUrl, registration) {
        if (!registration) return;
        registrationRef = registration;
        intervalId = window.setInterval(() => {
          registration.update().catch(() => {});
        }, 60 * 60 * 1000);
      },
      onRegisterError(err) {
        console.warn('[ACADOVA PWA] Service worker registration skipped/failed:', err);
      },
    });

    updateFnRef.current = updateSW;

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible' && registrationRef) {
        registrationRef.update().catch(() => {});
      }
    }

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (intervalId) window.clearInterval(intervalId);
    };
  }, []);

  if (!needRefresh) return null;

  return (
    <aside className="pwa-update-banner" role="status" aria-live="polite">
      <div className="pwa-update-banner__text">
        <strong>Update available</strong>
        <span>A newer version of ACADOVA is ready.</span>
      </div>
      <div className="pwa-update-banner__actions">
        <button
          type="button"
          className="btn btn--primary pwa-update-banner__btn"
          onClick={() => updateFnRef.current?.(true)}
        >
          Update now
        </button>
        <button
          type="button"
          className="btn btn--ghost pwa-update-banner__btn"
          onClick={() => setNeedRefresh(false)}
        >
          Later
        </button>
      </div>
    </aside>
  );
}
