import assert from 'node:assert/strict';
import test from 'node:test';
import {
  comboFromKeyboardEvent,
  createDefaultPreferences,
  DEFAULT_SHORTCUTS,
  findShortcutConflicts,
  formatShortcutCombo,
  matchShortcutEvent,
  normalizeShortcutCombo,
  parseShortcutsBackup,
  resetAllShortcuts,
  resetShortcut,
  resolveShortcuts,
  serializeShortcutsBackup,
  setShortcutBinding,
  setShortcutEnabled,
} from './shortcuts';

test('default shortcuts catalog has zero duplicate combos and covers all core modules', () => {
  assert.ok(DEFAULT_SHORTCUTS.length >= 45, `Expected comprehensive catalog, got ${DEFAULT_SHORTCUTS.length}`);
  const prefs = createDefaultPreferences();
  const conflicts = findShortcutConflicts(prefs);
  assert.deepEqual(conflicts, [], `Found default shortcut conflicts: ${JSON.stringify(conflicts)}`);

  const ids = new Set(DEFAULT_SHORTCUTS.map((s) => s.id));
  assert.equal(ids.size, DEFAULT_SHORTCUTS.length, 'Shortcut IDs must be unique');

  // Verify coverage across all major areas
  for (const required of [
    'nav.customers',
    'nav.orders',
    'nav.inventory',
    'nav.lens-inventory',
    'nav.settings',
    'action.quickSearch',
    'action.addCustomer',
    'action.addRepair',
    'action.toggleAssistant',
    'action.shortcutsGuide',
    'system.toggleTheme',
    'system.toggleLang',
    'inv.tab.products',
    'inv.tab.labels',
    'inv.tab.branches',
    'inv.action.addProduct',
    'lens.tab.minus',
    'lens.tab.fin',
    'lens.tab.search',
  ]) {
    assert.ok(ids.has(required), `Missing required shortcut: ${required}`);
  }
});

test('normalizeShortcutCombo canonicalizes modifiers and keys', () => {
  assert.equal(normalizeShortcutCombo('ctrl + shift + k'), 'Ctrl+Shift+K');
  assert.equal(normalizeShortcutCombo('cmd+k'), 'Ctrl+K');
  assert.equal(normalizeShortcutCombo('option+1'), 'Alt+1');
  assert.equal(normalizeShortcutCombo('f2'), 'F2');
  assert.equal(normalizeShortcutCombo('esc'), 'Escape');
  assert.equal(normalizeShortcutCombo(''), '');
  assert.equal(normalizeShortcutCombo('Ctrl+Alt'), '');
});

test('comboFromKeyboardEvent works identically for Arabic and English layouts via event.code', () => {
  // User pressing Ctrl+K while OS keyboard is set to Arabic (e.key === 'ن')
  assert.equal(
    comboFromKeyboardEvent({
      key: 'ن',
      code: 'KeyK',
      ctrlKey: true,
      metaKey: false,
      altKey: false,
      shiftKey: false,
    }),
    'Ctrl+K'
  );
  // User pressing Alt+Shift+2 with Arabic layout
  assert.equal(
    comboFromKeyboardEvent({
      key: '@',
      code: 'Digit2',
      ctrlKey: false,
      metaKey: false,
      altKey: true,
      shiftKey: true,
    }),
    'Alt+Shift+2'
  );
  // Pure modifier press returns null
  assert.equal(
    comboFromKeyboardEvent({
      key: 'Shift',
      code: 'ShiftLeft',
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: true,
    }),
    null
  );
});

test('formatShortcutCombo renders clean readable keycaps', () => {
  assert.equal(formatShortcutCombo('Alt+ArrowUp', 'ar'), 'Alt + ↑');
  assert.equal(formatShortcutCombo('Escape', 'ar'), 'Esc');
  assert.equal(formatShortcutCombo('', 'ar'), 'غير معيّن');
  assert.equal(formatShortcutCombo('', 'en'), 'Unassigned');
});

test('conflict detection flags two enabled shortcuts with the same combo', () => {
  let prefs = createDefaultPreferences();
  prefs = setShortcutBinding(prefs, 'nav.orders', 'Alt+1');
  const conflicts = findShortcutConflicts(prefs);
  assert.equal(conflicts.length, 1);
  assert.equal(conflicts[0].combo, 'Alt+1');
  assert.deepEqual(conflicts[0].ids.sort(), ['nav.customers', 'nav.orders']);

  // Disabling one resolves the conflict
  prefs = setShortcutEnabled(prefs, 'nav.orders', false);
  assert.deepEqual(findShortcutConflicts(prefs), []);
});

test('matchShortcutEvent respects global toggle, disabled shortcuts, modals, and inputs', () => {
  let prefs = createDefaultPreferences();
  const ctrlK = {
    key: 'k',
    code: 'KeyK',
    ctrlKey: true,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: { tagName: 'INPUT' },
  };
  assert.equal(matchShortcutEvent(ctrlK, prefs)?.id, 'action.quickSearch');

  // Rebind to single letter 'x' (non-input safe)
  prefs = setShortcutBinding(prefs, 'action.addCustomer', 'X');
  assert.equal(
    matchShortcutEvent(
      { key: 'x', code: 'KeyX', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: { tagName: 'DIV' } },
      prefs
    )?.id,
    'action.addCustomer'
  );
  // Plain single-key custom binding must NOT fire while typing inside an input
  assert.equal(
    matchShortcutEvent(
      { key: 'x', code: 'KeyX', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: { tagName: 'INPUT' } },
      prefs
    ),
    null
  );
  // Even an action whose default allows input combos (e.g. Ctrl+K) must NOT fire inside input when rebound to plain 'X'
  const prefsWithPlainSearch = setShortcutBinding(createDefaultPreferences(), 'action.quickSearch', 'X');
  assert.equal(
    matchShortcutEvent(
      { key: 'x', code: 'KeyX', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: { tagName: 'INPUT' } },
      prefsWithPlainSearch
    ),
    null
  );
  assert.equal(
    matchShortcutEvent(
      { key: 'x', code: 'KeyX', ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, target: { tagName: 'DIV' } },
      prefsWithPlainSearch
    )?.id,
    'action.quickSearch'
  );

  // Disabled globally stops matching
  prefs = { ...prefs, globalEnabled: false };
  assert.equal(matchShortcutEvent(ctrlK, prefs), null);

  // Re-enable globally, test modal safety
  prefs = { ...prefs, globalEnabled: true };
  assert.equal(
    matchShortcutEvent(
      { key: '1', code: 'Digit1', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false, target: { tagName: 'DIV' } },
      prefs,
      { isModalOpen: true }
    ),
    null
  );
  // Modal-safe shortcut still fires while modal is open
  assert.equal(
    matchShortcutEvent(
      { key: 'd', code: 'KeyD', ctrlKey: false, metaKey: false, altKey: true, shiftKey: false, target: { tagName: 'DIV' } },
      prefs,
      { isModalOpen: true }
    )?.id,
    'system.toggleTheme'
  );
});

test('reset and JSON backup export/import round-trip cleanly', () => {
  let prefs = createDefaultPreferences();
  prefs = setShortcutBinding(prefs, 'nav.customers', 'F12');
  prefs = setShortcutEnabled(prefs, 'system.scrollBottom', false);
  prefs = { ...prefs, showToastOnTrigger: true };

  const json = serializeShortcutsBackup(prefs);
  const restored = parseShortcutsBackup(json);
  assert.ok(restored);
  assert.equal(restored.showToastOnTrigger, true);
  assert.equal(resolveShortcuts(restored).find((s) => s.id === 'nav.customers')?.combo, 'F12');
  assert.equal(resolveShortcuts(restored).find((s) => s.id === 'system.scrollBottom')?.enabled, false);

  const afterOne = resetShortcut(restored, 'nav.customers');
  assert.equal(resolveShortcuts(afterOne).find((s) => s.id === 'nav.customers')?.combo, 'Alt+1');
  assert.equal(resolveShortcuts(afterOne).find((s) => s.id === 'system.scrollBottom')?.enabled, false);

  const afterAll = resetAllShortcuts(afterOne);
  assert.deepEqual(afterAll.overrides, {});
  assert.equal(parseShortcutsBackup('not json'), null);
});
