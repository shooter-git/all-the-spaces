import { registerSW } from 'virtual:pwa-register';
import { useEffect, useState } from 'react';

interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferredPrompt: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();
const notify = () => {
  for (const l of listeners) l();
};

window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault();
  deferredPrompt = e as BeforeInstallPromptEvent;
  notify();
});
window.addEventListener('appinstalled', () => {
  deferredPrompt = null;
  notify();
});

export function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: fullscreen)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

export function isIos(): boolean {
  return (
    /iphone|ipad|ipod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
}

/** How (and whether) this device can install the app. */
export function useInstall() {
  const [, force] = useState(0);
  useEffect(() => {
    const l = () => force((n) => n + 1);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  if (isStandalone()) return { mode: 'installed' as const };
  if (deferredPrompt) {
    const prompt = deferredPrompt;
    return {
      mode: 'prompt' as const,
      install: async () => {
        await prompt.prompt();
        await prompt.userChoice;
        deferredPrompt = null;
        notify();
      },
    };
  }
  if (isIos()) return { mode: 'ios-guide' as const };
  return { mode: 'unavailable' as const };
}

let updateSW: ((reload?: boolean) => Promise<void>) | undefined;
const updateListeners = new Set<() => void>();
let updateReady = false;

/** How long the first visit's copy of the app waits, at most, for a place to finish opening. */
const OPENING_MS = 60_000;

export function startServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const register = () => {
    updateSW = registerSW({
      onNeedRefresh() {
        updateReady = true;
        for (const l of updateListeners) l();
      },
    });
  };
  // Been here before: look for a new version straight away.
  if (navigator.serviceWorker.controller) return register();
  // The first visit: keeping a copy of the whole app for next time (about 3 MB) waits until what
  // they came for is on screen, rather than sharing the connection with it.
  let waiting = true;
  const once = () => {
    if (!waiting) return;
    waiting = false;
    window.removeEventListener('ats:open', once);
    register();
  };
  window.addEventListener('ats:open', once);
  const opening = /^\/space\/[\w-]+\/?$/.test(window.location.pathname);
  window.setTimeout(once, opening ? OPENING_MS : 4000);
}

/** True when a new version of the app has downloaded and is waiting. */
export function useUpdateReady() {
  const [ready, setReady] = useState(updateReady);
  useEffect(() => {
    const l = () => setReady(true);
    updateListeners.add(l);
    return () => {
      updateListeners.delete(l);
    };
  }, []);
  return { ready, apply: () => updateSW?.(true) };
}

/** Clears anything this device cached for the signed-in user (called on sign-out). */
export async function clearPrivateCaches() {
  if ('caches' in window) {
    const keys = await caches.keys();
    await Promise.all(
      keys.filter((k) => !k.startsWith('workbox-precache')).map((k) => caches.delete(k)),
    );
  }
  try {
    sessionStorage.clear();
  } catch {
    // Storage may be unavailable (private mode); nothing to clear then.
  }
}
