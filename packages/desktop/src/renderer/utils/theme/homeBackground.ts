import { useSyncExternalStore } from 'react';

const KEY = 'aionui.homeBackground';
const CHANGE = 'aionui:home-background';
let fallback: boolean | undefined;

function readBackground(): boolean {
  if (fallback !== undefined) return fallback;
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

function subscribe(notify: () => void) {
  window.addEventListener('storage', notify);
  window.addEventListener(CHANGE, notify);
  return () => {
    window.removeEventListener('storage', notify);
    window.removeEventListener(CHANGE, notify);
  };
}

/** Keep the optional homepage artwork in sync with the appearance panel. */
export function useHomeBackground(): boolean {
  return useSyncExternalStore(subscribe, readBackground, () => true);
}

/** Store a device preference without changing the shared theme. */
export function setHomeBackground(enabled: boolean): void {
  try {
    localStorage.setItem(KEY, enabled ? 'on' : 'off');
    fallback = undefined;
  } catch {
    fallback = enabled;
  }
  window.dispatchEvent(new Event(CHANGE));
}
