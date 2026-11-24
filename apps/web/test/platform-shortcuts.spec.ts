import { beforeEach, describe, expect, it } from 'vitest';
import {
  detectClientPlatform,
  formatKeyToken,
  formatShortcutAriaLabel,
  formatShortcutCompact,
  getPlatformLabel,
  resolveEffectivePlatform,
} from '@lib/platform';
import {
  bindingToKeyMatcher,
  findShortcutConflict,
  isReservedBrowserCombo,
  isSingleKeyBinding,
  isValidBindingKeys,
  keyboardEventToBindingKeys,
  resolveShortcutIsSequence,
  resolveShortcutKeys,
  sanitizeCustomBindings,
} from '@lib/shortcuts-registry';
import {
  DEFAULT_SHORTCUTS_SETTINGS,
  useShortcutsStore,
} from '@store/shortcuts.store';

describe('platform OS detection & keycap formatting', () => {
  it('detects macOS from modern userAgentData before userAgent', () => {
    expect(
      detectClientPlatform({
        userAgentData: { platform: 'macOS' },
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)',
      }),
    ).toBe('mac');
  });

  it('detects Windows and Linux accurately from userAgent', () => {
    expect(
      detectClientPlatform({
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
      }),
    ).toBe('windows');

    expect(
      detectClientPlatform({
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36',
      }),
    ).toBe('linux');

    expect(
      detectClientPlatform({
        userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)',
      }),
    ).toBe('mac');
  });

  it('handles missing or empty navigator cleanly', () => {
    expect(detectClientPlatform({ userAgentData: undefined, userAgent: '' })).toBe('unknown');
    expect(detectClientPlatform({ userAgent: '' })).toBe('unknown');
  });

  it('resolves user platformOverride strictly ahead of detected platform', () => {
    expect(resolveEffectivePlatform('mac', 'windows')).toBe('mac');
    expect(resolveEffectivePlatform('windows', 'mac')).toBe('windows');
    expect(resolveEffectivePlatform('auto', 'mac')).toBe('mac');
    expect(resolveEffectivePlatform('auto', 'linux')).toBe('linux');
  });

  it('formats modifier keycaps and spoken ARIA labels per OS', () => {
    expect(getPlatformLabel('mac')).toBe('macOS');
    expect(getPlatformLabel('windows')).toBe('Windows');

    expect(formatKeyToken('Mod', 'mac')).toBe('⌘');
    expect(formatKeyToken('Alt', 'mac')).toBe('⌥');
    expect(formatKeyToken('Mod', 'windows')).toBe('Ctrl');
    expect(formatKeyToken('Alt', 'windows')).toBe('Alt');

    expect(formatShortcutCompact(['Mod', 'K'], 'mac')).toBe('⌘K');
    expect(formatShortcutCompact(['Mod', 'K'], 'windows')).toBe('Ctrl+K');
    expect(formatShortcutCompact(['G', 'S'], 'windows', true)).toBe('G S');

    expect(formatShortcutAriaLabel(['Mod', 'K'], 'mac')).toBe('Command plus K');
    expect(formatShortcutAriaLabel(['Mod', 'K'], 'windows')).toBe(
      'Control plus K',
    );
    expect(formatShortcutAriaLabel(['Alt', '1'], 'mac')).toBe('Option plus 1');
    expect(formatShortcutAriaLabel(['G', 'S'], 'windows', true)).toBe(
      'G then S',
    );
  });
});

describe('shortcuts registry hardening & custom remapping', () => {
  it('detects single-key bindings vs modifier combos accurately', () => {
    expect(isSingleKeyBinding(['/'])).toBe(true);
    expect(isSingleKeyBinding(['J'])).toBe(true);
    expect(isSingleKeyBinding(['G', 'S'])).toBe(true);
    expect(isSingleKeyBinding(['Alt', '1'])).toBe(false);
    expect(isSingleKeyBinding(['Mod', 'K'])).toBe(false);
    expect(isSingleKeyBinding(['Escape'])).toBe(false);
  });

  it('blocks reserved browser combinations and invalid tokens', () => {
    expect(isReservedBrowserCombo(['Mod', 'W'])).toBe(true);
    expect(isReservedBrowserCombo(['Mod', 'T'])).toBe(true);
    expect(isReservedBrowserCombo(['Mod', 'R'])).toBe(true);
    expect(isReservedBrowserCombo(['Mod', 'Shift', 'N'])).toBe(true);
    expect(isReservedBrowserCombo(['Mod', 'K'])).toBe(false);
    expect(isReservedBrowserCombo(['Alt', 'F'])).toBe(false);

    expect(isValidBindingKeys(['Alt', 'F'])).toBe(true);
    expect(isValidBindingKeys(['/'])).toBe(true);
    expect(isValidBindingKeys([])).toBe(false);
    expect(isValidBindingKeys(['Mod'])).toBe(false);
    expect(isValidBindingKeys(['Mod', 'W'])).toBe(false);
    expect(isValidBindingKeys(['<script>'])).toBe(false);
  });

  it('sanitizes persisted customBindings against prototype pollution and locked IDs', () => {
    const malicious = JSON.parse(
      '{"__proto__":["A"],"global-close-modal":["X"],"global-focus-search":["Alt","F"],"unknown-id":["Y"],"bad-combo":["Mod","W"]}',
    ) as Record<string, unknown>;

    const cleaned = sanitizeCustomBindings(malicious);
    expect(Object.keys(cleaned)).toEqual(['global-focus-search']);
    expect(cleaned['global-focus-search']).toEqual(['Alt', 'F']);
    expect(Object.prototype.hasOwnProperty.call(cleaned, '__proto__')).toBe(
      false,
    );
  });

  it('detects conflicts scoped to role and ignores unrelated/other-role conflicts', () => {
    const conflict = findShortcutConflict(
      'global-focus-search',
      ['Alt', '1'],
      'ADMIN',
    );
    expect(conflict?.id).toBe('agent-view-dashboard');

    const noCustomerConflict = findShortcutConflict(
      'global-focus-search',
      ['Alt', '1'],
      'USER',
    );
    expect(noCustomerConflict).toBeNull();
  });

  it('converts resolved bindings to key matcher options and supports macOS Option e.code', () => {
    expect(bindingToKeyMatcher(['Mod', 'K'])).toEqual({
      key: 'k',
      modifiers: { ctrlOrMeta: true },
    });
    expect(bindingToKeyMatcher(['G', 'S'], true)).toEqual({
      sequence: ['g', 's'],
    });
    expect(resolveShortcutIsSequence('global-settings', { 'global-settings': ['Alt', 'G'] })).toBe(false);
    expect(resolveShortcutKeys('global-settings', { 'global-settings': ['Alt', 'G'] })).toEqual(['Alt', 'G']);

    const macOptionEvent = {
      key: '¡',
      code: 'Digit1',
      ctrlKey: false,
      metaKey: false,
      altKey: true,
      shiftKey: false,
    } as KeyboardEvent;
    expect(keyboardEventToBindingKeys(macOptionEvent)).toEqual(['Alt', '1']);
  });
});

describe('useShortcutsStore defensive state normalization', () => {
  beforeEach(() => {
    useShortcutsStore.getState().resetToDefaults();
  });

  it('updates platformOverride, customBindings, and disableSingleKeyShortcuts cleanly', () => {
    const store = useShortcutsStore.getState();
    store.setPlatformOverride('mac');
    store.setCustomBinding('global-focus-search', ['Alt', 'F']);
    store.updateSettings({ disableSingleKeyShortcuts: true });

    const next = useShortcutsStore.getState();
    expect(next.platformOverride).toBe('mac');
    expect(next.customBindings['global-focus-search']).toEqual(['Alt', 'F']);
    expect(next.disableSingleKeyShortcuts).toBe(true);

    next.resetCustomBinding('global-focus-search');
    expect(useShortcutsStore.getState().customBindings).toEqual({});

    next.resetToDefaults();
    expect(useShortcutsStore.getState().platformOverride).toBe('auto');
    expect(useShortcutsStore.getState().disableSingleKeyShortcuts).toBe(
      DEFAULT_SHORTCUTS_SETTINGS.disableSingleKeyShortcuts,
    );
  });

  it('ignores invalid or locked custom bindings in setCustomBinding', () => {
    const store = useShortcutsStore.getState();
    store.setCustomBinding('global-close-modal', ['Alt', 'Q']);
    store.setCustomBinding('global-focus-search', ['Mod', 'W']);
    expect(useShortcutsStore.getState().customBindings).toEqual({});
  });
});
