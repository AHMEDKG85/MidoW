import { installDomMutationGuard } from './utils/domPatch';
import { stripRecoveryQueryParam, triggerChunkRecoveryReload } from './utils/chunkRecovery';
import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import './index.css';
import './liquid-glass.css';
import './theme-overrides.css';
import { applyTheme, getSavedThemeId } from './themes';

// Install before React mounts so DOM mutations from browser translation
// or extensions cannot make React's removeChild/insertBefore throw.
installDomMutationGuard();
stripRecoveryQueryParam();
applyTheme(getSavedThemeId());

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', (event) => {
    event.preventDefault();
    void triggerChunkRecoveryReload();
  });
}

let isRefreshingForSwUpdate = false;
const hadActiveController =
  typeof navigator !== 'undefined' &&
  'serviceWorker' in navigator &&
  Boolean(navigator.serviceWorker.controller);

if (typeof navigator !== 'undefined' && 'serviceWorker' in navigator) {
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!hadActiveController || isRefreshingForSwUpdate) return;
    isRefreshingForSwUpdate = true;
    window.location.reload();
  });
}

const updateSW = registerSW({
  immediate: true,
  onNeedRefresh() {
    void updateSW(true);
  },
  onRegisteredSW(_swUrl, registration) {
    if (!registration) return;
    const triggerCheck = () => {
      void registration.update().catch(() => {});
    };
    triggerCheck();
    window.addEventListener('focus', triggerCheck);
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        triggerCheck();
      }
    });
    window.setInterval(triggerCheck, 15 * 60 * 1000);
  },
});

createRoot(document.getElementById('root')!).render(<App />);
