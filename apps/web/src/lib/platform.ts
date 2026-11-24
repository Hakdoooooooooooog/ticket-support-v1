export type ClientPlatform = 'mac' | 'windows' | 'linux' | 'unknown';
export type PlatformPreference = 'auto' | 'mac' | 'windows' | 'linux';
export type EffectivePlatform = 'mac' | 'windows' | 'linux';

interface NavigatorWithUAData extends Navigator {
  userAgentData?: {
    platform?: string;
  };
}

/**
 * Privacy-safe, low-entropy OS detection on the client only.
 * Reads standard User-Agent Client Hints (`userAgentData.platform`) first and
 * falls back to `userAgent`, avoiding deprecated `navigator.platform` and
 * never persisting or transmitting OS fingerprints over the network.
 */
export function detectClientPlatform(nav?: Pick<Navigator, 'userAgent'> & { userAgentData?: { platform?: string } }): ClientPlatform {
  const targetNav =
    nav ?? (typeof navigator !== 'undefined' ? (navigator as NavigatorWithUAData) : undefined);
  if (!targetNav) return 'unknown';

  const uaPlatform = targetNav.userAgentData?.platform?.trim().toLowerCase() ?? '';
  if (uaPlatform) {
    if (uaPlatform.includes('mac') || uaPlatform === 'ios' || uaPlatform.includes('iphone') || uaPlatform.includes('ipad')) {
      return 'mac';
    }
    if (uaPlatform.includes('win')) {
      return 'windows';
    }
    if (uaPlatform.includes('linux') || uaPlatform.includes('chrome') || uaPlatform.includes('cros') || uaPlatform.includes('android')) {
      return 'linux';
    }
  }

  const ua = targetNav.userAgent?.toLowerCase() ?? '';
  if (/(macintosh|mac os x|iphone|ipad|ipod)/.test(ua)) {
    return 'mac';
  }
  if (/(windows|win32|win64)/.test(ua)) {
    return 'windows';
  }
  if (/(linux|x11|cros|android)/.test(ua)) {
    return 'linux';
  }
  return 'unknown';
}

export function resolveEffectivePlatform(
  preference: PlatformPreference,
  detected: ClientPlatform,
): EffectivePlatform {
  if (preference === 'mac' || preference === 'windows' || preference === 'linux') {
    return preference;
  }
  if (detected === 'mac' || detected === 'windows' || detected === 'linux') {
    return detected;
  }
  return 'windows';
}

export function getPlatformLabel(platform: ClientPlatform | PlatformPreference): string {
  switch (platform) {
    case 'mac':
      return 'macOS';
    case 'windows':
      return 'Windows';
    case 'linux':
      return 'Linux';
    case 'auto':
      return 'Auto-detect';
    default:
      return 'Standard';
  }
}

export function formatKeyToken(token: string, platform: EffectivePlatform): string {
  const isMac = platform === 'mac';
  switch (token) {
    case 'Mod':
      return isMac ? '⌘' : 'Ctrl';
    case 'Ctrl':
      return isMac ? '⌃' : 'Ctrl';
    case 'Alt':
      return isMac ? '⌥' : 'Alt';
    case 'Shift':
      return isMac ? '⇧' : 'Shift';
    case 'Enter':
      return isMac ? '↩' : 'Enter';
    default:
      return token;
  }
}

export function formatKeyAriaToken(token: string, platform: EffectivePlatform): string {
  const isMac = platform === 'mac';
  switch (token) {
    case 'Mod':
      return isMac ? 'Command' : 'Control';
    case 'Ctrl':
      return 'Control';
    case 'Alt':
      return isMac ? 'Option' : 'Alt';
    case 'Shift':
      return 'Shift';
    case 'Esc':
      return 'Escape';
    case 'Enter':
      return isMac ? 'Return' : 'Enter';
    case '↑':
      return 'Up Arrow';
    case '↓':
      return 'Down Arrow';
    case '/':
      return 'Slash';
    default:
      return token;
  }
}

const MODIFIER_TOKENS = new Set(['Mod', 'Ctrl', 'Alt', 'Shift']);

export function formatShortcutCompact(
  keys: readonly string[],
  platform: EffectivePlatform,
  isSequence = false,
): string {
  if (keys.length === 0) return '';
  if (isSequence) {
    return keys.map((k) => formatKeyToken(k, platform)).join(' ');
  }
  const hasModifier = keys.some((k) => MODIFIER_TOKENS.has(k));
  const formatted = keys.map((k) => formatKeyToken(k, platform));
  if (!hasModifier) {
    return formatted.join(' / ');
  }
  return platform === 'mac' ? formatted.join('') : formatted.join('+');
}

export function formatShortcutAriaLabel(
  keys: readonly string[],
  platform: EffectivePlatform,
  isSequence = false,
): string {
  if (keys.length === 0) return '';
  const spoken = keys.map((k) => formatKeyAriaToken(k, platform));
  if (isSequence) {
    return spoken.join(' then ');
  }
  const hasModifier = keys.some((k) => MODIFIER_TOKENS.has(k));
  return hasModifier ? spoken.join(' plus ') : spoken.join(' or ');
}
