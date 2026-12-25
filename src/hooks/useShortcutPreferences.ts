import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  DEFAULT_SHORTCUTS,
  findShortcutConflicts,
  loadShortcutPreferences,
  resetAllShortcuts,
  resetShortcut,
  resolveShortcuts,
  saveShortcutPreferences,
  setShortcutBinding,
  setShortcutEnabled,
  SHORTCUT_STORAGE_KEY,
  SHORTCUTS_CHANGED_EVENT,
  ShortcutPreferences,
} from '../utils/shortcuts';

export function useShortcutPreferences() {
  const [prefs, setPrefs] = useState<ShortcutPreferences>(() => loadShortcutPreferences());
  const prefsRef = useRef<ShortcutPreferences>(prefs);
  prefsRef.current = prefs;

  useEffect(() => {
    const onCustom = (evt: Event) => {
      const next = (evt as CustomEvent<ShortcutPreferences>).detail;
      if (next) {
        if (next === prefsRef.current) return;
        prefsRef.current = next;
        setPrefs(next);
      } else {
        const reloaded = loadShortcutPreferences();
        prefsRef.current = reloaded;
        setPrefs(reloaded);
      }
    };
    const onStorage = (evt: StorageEvent) => {
      if (evt.key === SHORTCUT_STORAGE_KEY) {
        const reloaded = loadShortcutPreferences();
        prefsRef.current = reloaded;
        setPrefs(reloaded);
      }
    };
    window.addEventListener(SHORTCUTS_CHANGED_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(SHORTCUTS_CHANGED_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const commit = useCallback((updater: (prev: ShortcutPreferences) => ShortcutPreferences) => {
    const next = updater(prefsRef.current);
    prefsRef.current = next;
    setPrefs(next);
    saveShortcutPreferences(next);
  }, []);

  const setGlobalEnabled = useCallback(
    (globalEnabled: boolean) => commit((prev) => ({ ...prev, globalEnabled })),
    [commit]
  );

  const setShowToastOnTrigger = useCallback(
    (showToastOnTrigger: boolean) => commit((prev) => ({ ...prev, showToastOnTrigger })),
    [commit]
  );

  const updateBinding = useCallback(
    (id: string, combo: string) => commit((prev) => setShortcutBinding(prev, id, combo)),
    [commit]
  );

  const toggleEnabled = useCallback(
    (id: string, enabled: boolean) => commit((prev) => setShortcutEnabled(prev, id, enabled)),
    [commit]
  );

  const resetOne = useCallback((id: string) => commit((prev) => resetShortcut(prev, id)), [commit]);

  const resetAll = useCallback(() => commit((prev) => resetAllShortcuts(prev)), [commit]);

  const replaceAll = useCallback((next: ShortcutPreferences) => {
    saveShortcutPreferences(next);
    setPrefs(next);
  }, []);

  const resolvedShortcuts = useMemo(() => resolveShortcuts(prefs), [prefs]);
  const conflicts = useMemo(() => findShortcutConflicts(prefs), [prefs]);

  const comboById = useMemo(() => {
    const map = new Map<string, string>();
    for (const s of resolvedShortcuts) {
      if (s.enabled && s.combo) map.set(s.id, s.combo);
    }
    return map;
  }, [resolvedShortcuts]);

  return {
    prefs,
    totalCount: DEFAULT_SHORTCUTS.length,
    resolvedShortcuts,
    conflicts,
    comboById,
    setGlobalEnabled,
    setShowToastOnTrigger,
    updateBinding,
    toggleEnabled,
    resetOne,
    resetAll,
    replaceAll,
  };
}
