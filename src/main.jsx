import React from 'react';
import ReactDOM from 'react-dom/client';
import IPLAuction from './ipl-auction.jsx';

// ── Capacitor + iOS initialisation ───────────────────────────────────────────
async function initApp() {

  // Only run native plugin code when inside Capacitor (iPhone / simulator)
  if (window.Capacitor?.isNativePlatform()) {

    // ── SplashScreen: hide as soon as JS is ready ──────────────────────────
    try {
      const { SplashScreen } = await import('@capacitor/splash-screen');
      await SplashScreen.hide({ fadeOutDuration: 300 });
    } catch (e) {
      // SplashScreen plugin not available — safe to ignore
    }

    // ── StatusBar: dark style with transparent background ──────────────────
    // Each call wrapped separately — setBackgroundColor is UNIMPLEMENTED on
    // some iOS versions, but setStyle and setOverlaysWebView work fine.
    try {
      const { StatusBar } = await import('@capacitor/status-bar');
      await StatusBar.setStyle({ style: 'dark' });
    } catch (e) {}

    try {
      const { StatusBar } = await import('@capacitor/status-bar');
      await StatusBar.setOverlaysWebView({ value: true });
    } catch (e) {}

    // NOTE: Do NOT call StatusBar.setBackgroundColor() — it is unimplemented
    // on iOS and will produce a console error. The dark background comes from
    // the app CSS (--bg: #07070f) and Info.plist UIStatusBarStyle setting.

    // ── Keyboard: resize body so content shifts up when keyboard appears ───
    try {
      const { Keyboard } = await import('@capacitor/keyboard');
      await Keyboard.setResizeMode({ mode: 'body' });

      // When keyboard hides, scroll back to top to prevent stuck viewport
      Keyboard.addListener('keyboardDidHide', () => {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      });

      // When keyboard appears, ensure focused input is visible
      Keyboard.addListener('keyboardDidShow', () => {
        const el = document.activeElement;
        if (el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) {
          setTimeout(() => {
            el.scrollIntoView({ behavior: 'smooth', block: 'center' });
          }, 100);
        }
      });
    } catch (e) {}

    // ── App: handle hardware back button (Android / swipe-back) ───────────
    try {
      const { App } = await import('@capacitor/app');
      App.addListener('backButton', ({ canGoBack }) => {
        if (!canGoBack) {
          App.minimizeApp?.();
        }
      });

      // Resume handler: re-sync multiplayer room on app foreground
      App.addListener('appStateChange', ({ isActive }) => {
        if (isActive) {
          window.dispatchEvent(new CustomEvent('app-resume'));
        }
      });
    } catch (e) {}

    // ── Haptics: expose globally for React to use on bid/sold events ───────
    try {
      const { Haptics, ImpactStyle } = await import('@capacitor/haptics');
      window.__hapticImpact = async (style = 'medium') => {
        try {
          await Haptics.impact({
            style: style === 'heavy' ? ImpactStyle.Heavy
                 : style === 'light' ? ImpactStyle.Light
                 : ImpactStyle.Medium
          });
        } catch {}
      };
    } catch (e) {
      window.__hapticImpact = () => {};
    }

  } else {
    // Web / Claude artifact mode — provide haptic no-op
    window.__hapticImpact = () => {};
  }

  // ── Global browser-level fixes ─────────────────────────────────────────

  // Disable right-click / long-press context menu
  document.addEventListener('contextmenu', e => e.preventDefault());

  // Passive touch listeners — required for smooth scroll performance on iOS
  document.addEventListener('touchstart', () => {}, { passive: true });
  document.addEventListener('touchmove', () => {}, { passive: true });

  // Prevent double-tap zoom on buttons (iOS Safari default behaviour)
  let lastTouchEnd = 0;
  document.addEventListener('touchend', (e) => {
    const now = Date.now();
    if (now - lastTouchEnd < 300) {
      if (e.target.tagName !== 'INPUT' && e.target.tagName !== 'TEXTAREA') {
        e.preventDefault();
      }
    }
    lastTouchEnd = now;
  }, { passive: false });

  // Prevent iOS overscroll / rubber-band bounce on the document body itself
  document.body.addEventListener('touchmove', (e) => {
    if (e.target === document.body || e.target === document.documentElement) {
      e.preventDefault();
    }
  }, { passive: false });

  // ── Mount React app ────────────────────────────────────────────────────
  ReactDOM.createRoot(document.getElementById('root')).render(
    <React.StrictMode>
      <IPLAuction />
    </React.StrictMode>
  );
}

initApp();