'use client';

import { useState, useEffect, useRef, useCallback, useId } from 'react';
import { useShortcutsStore } from '@store/shortcuts.store';

export interface KeyShortcutModifiers {
  shift?: boolean;
  alt?: boolean;
  ctrlOrMeta?: boolean;
  /** If true, strictly matches modifier absence as well */
  exact?: boolean;
}

export interface KeyShortcutBinding {
  /** The key or keys to match (case-insensitive for alphabet characters) */
  key?: string | string[];
  /** Two or more keys to match in sequence within 1.5s (e.g. ['g', 's']) */
  sequence?: string[];
  /** Whether the key repeats while physically held down (default: false for discrete actions) */
  repeatable?: boolean;
  /** Minimum interval in milliseconds between repeated triggers when held (default: 70ms) */
  throttleMs?: number;
  /** Whether to invoke e.preventDefault() on matching keystroke (default: true) */
  preventDefault?: boolean;
  /** Specific routes where this shortcut is allowed to fire (e.g. ['/portal', '/admin']) */
  activeRoutes?: string[];
  /** Modifier constraints (Shift, Alt, Ctrl/Cmd) */
  modifiers?: KeyShortcutModifiers;
  /** Condition whether this binding is currently active */
  enabled?: boolean | (() => boolean);
  /** Whether to allow firing even when typing inside an input (default: false) */
  allowInInputs?: boolean;
  /** The action handler to invoke */
  handler: (e: KeyboardEvent) => void;
}

export type OverlayPriority = 'base' | 'drawer' | 'modal' | 'lightbox';

const PRIORITY_ORDER: Record<OverlayPriority, number> = {
  base: 10,
  drawer: 20,
  modal: 30,
  lightbox: 40,
};

// Global registry of active overlay priorities to ensure top-most layer owns priority shortcuts
const activeOverlayStack: Array<{ id: string; priority: OverlayPriority }> = [];

export interface UseKeyHoldRateLimitOptions {
  /** Whether this listener hook is active (default: true) */
  enabled?: boolean;
  /** Array of keyboard shortcut bindings */
  shortcuts?: KeyShortcutBinding[];
  /** Default throttle cadence in ms for repeatable continuous keys (default: 70ms) */
  defaultThrottleMs?: number;
  /** The active pathname of the route (e.g. from usePathname()) */
  currentPathname?: string;
  /** Target scope routes for all shortcuts in this hook instance */
  activeRoutes?: string[];
  /** Overlay layer level for modal stack arbitration (default: 'base') */
  priority?: OverlayPriority;
  /** HTML tag names to ignore when focused (default: INPUT, TEXTAREA, SELECT) */
  ignoredTags?: string[];
  /** Whether to allow firing even when typing inside an input (default: false) */
  allowInInputs?: boolean;
}

export interface ModifiersState {
  isShiftHeld: boolean;
  isAltHeld: boolean;
  isSpaceHeld: boolean;
  isCtrlOrMetaHeld: boolean;
}

/**
 * Universal keyboard rate-limiting and hold hook for web portals.
 * - Guards discrete actions against infinite OS key-repeat loops (e.repeat === true).
 * - Smoothly throttles continuous actions (zoom, pan, list navigation) while held.
 * - Tracks modifier keys (Shift, Alt, Space, Ctrl/Cmd) with reactive state and synchronous refs.
 * - Route-aware: only triggers if currentPathname matches shortcut activeRoutes.
 * - Layer-aware: pauses lower-level shortcuts when higher-level overlays are active.
 */
export function useKeyHoldRateLimit({
  enabled = true,
  shortcuts = [],
  defaultThrottleMs = 70,
  currentPathname,
  activeRoutes,
  priority = 'base',
  ignoredTags = ['INPUT', 'TEXTAREA', 'SELECT'],
  allowInInputs = false,
}: UseKeyHoldRateLimitOptions = {}) {
  const [modifiers, setModifiers] = useState<ModifiersState>({
    isShiftHeld: false,
    isAltHeld: false,
    isSpaceHeld: false,
    isCtrlOrMetaHeld: false,
  });

  const modifiersRef = useRef<ModifiersState>({
    isShiftHeld: false,
    isAltHeld: false,
    isSpaceHeld: false,
    isCtrlOrMetaHeld: false,
  });

  const lastTriggerTimeMapRef = useRef<Map<string, number>>(new Map());
  const instanceId = useId();

  // Register overlay priority in global stack
  useEffect(() => {
    if (!enabled || priority === 'base') return;
    const entry = { id: instanceId, priority };
    activeOverlayStack.push(entry);
    return () => {
      const idx = activeOverlayStack.findIndex((e) => e.id === entry.id);
      if (idx !== -1) activeOverlayStack.splice(idx, 1);
    };
  }, [enabled, priority, instanceId]);

  // Keep synchronous refs updated outside of render
  const shortcutsRef = useRef(shortcuts);
  const currentPathnameRef = useRef(currentPathname);
  const activeRoutesRef = useRef(activeRoutes);
  const sequenceBufferRef = useRef<{ keys: string[]; lastTime: number }>({
    keys: [],
    lastTime: 0,
  });

  useEffect(() => {
    shortcutsRef.current = shortcuts;
    currentPathnameRef.current = currentPathname;
    activeRoutesRef.current = activeRoutes;
  });

  const updateModifiersFromEvent = useCallback((e: KeyboardEvent, isKeyUp: boolean = false) => {
    const shift = isKeyUp && e.key === 'Shift' ? false : e.shiftKey;
    const alt = isKeyUp && e.key === 'Alt' ? false : e.altKey;
    const ctrlOrMeta = isKeyUp && (e.key === 'Control' || e.key === 'Meta') ? false : (e.ctrlKey || e.metaKey);
    let space = modifiersRef.current.isSpaceHeld;
    if (e.code === 'Space' || e.key === ' ') {
      space = !isKeyUp;
    }

    const nextState: ModifiersState = {
      isShiftHeld: shift,
      isAltHeld: alt,
      isSpaceHeld: space,
      isCtrlOrMetaHeld: ctrlOrMeta,
    };

    modifiersRef.current = nextState;
    setModifiers((prev) => {
      if (
        prev.isShiftHeld === nextState.isShiftHeld &&
        prev.isAltHeld === nextState.isAltHeld &&
        prev.isSpaceHeld === nextState.isSpaceHeld &&
        prev.isCtrlOrMetaHeld === nextState.isCtrlOrMetaHeld
      ) {
        return prev;
      }
      return nextState;
    });
  }, []);

  const clearModifiers = useCallback(() => {
    const resetState: ModifiersState = {
      isShiftHeld: false,
      isAltHeld: false,
      isSpaceHeld: false,
      isCtrlOrMetaHeld: false,
    };
    modifiersRef.current = resetState;
    setModifiers(resetState);
    lastTriggerTimeMapRef.current.clear();
  }, []);

  useEffect(() => {
    if (!enabled) return;

    const handleKeyDown = (e: KeyboardEvent) => {
      // Never intercept active IME composition events (CJK/dead-key input)
      if (e.isComposing || e.keyCode === 229) {
        return;
      }

      updateModifiersFromEvent(e, false);

      const { shortcutsEnabled, disableSingleKeyShortcuts } =
        useShortcutsStore.getState();

      // Check if typing in form controls
      const target = e.target as HTMLElement | null;
      const isElement = Boolean(target && typeof target.getAttribute === 'function');
      const isInput =
        isElement &&
        (ignoredTags.includes(target?.tagName || '') ||
          Boolean(target?.isContentEditable) ||
          target?.getAttribute('contenteditable') === 'true');

      // Check overlay stack priority: if there is an overlay with strictly higher priority, yield
      if (activeOverlayStack.length > 0) {
        const highestActivePriority = activeOverlayStack.reduce((max, cur) => {
          return PRIORITY_ORDER[cur.priority] > PRIORITY_ORDER[max] ? cur.priority : max;
        }, 'base' as OverlayPriority);

        if (PRIORITY_ORDER[priority] < PRIORITY_ORDER[highestActivePriority]) {
          return;
        }
      }

      const rawKey = e.key;
      const lowerKey = rawKey.toLowerCase();
      const codeKey = e.code;
      const path = currentPathnameRef.current;
      const now = Date.now();
      const isEscapeEvent = rawKey === 'Escape' || codeKey === 'Escape';

      // WCAG 2.1.2: Escape must remain available even when shortcuts are disabled
      if (!shortcutsEnabled && !isEscapeEvent) {
        return;
      }

      // Track sequence keypresses when not typing in form inputs and no meta/ctrl modifiers
      if (!isInput && !e.ctrlKey && !e.metaKey && !e.altKey && !disableSingleKeyShortcuts) {
        if (now - sequenceBufferRef.current.lastTime > 1500) {
          sequenceBufferRef.current.keys = [];
        }
        sequenceBufferRef.current.keys.push(lowerKey);
        sequenceBufferRef.current.lastTime = now;
        if (sequenceBufferRef.current.keys.length > 5) {
          sequenceBufferRef.current.keys.shift();
        }
      } else {
        sequenceBufferRef.current.keys = [];
      }

      const activeList = shortcutsRef.current;
      for (let i = 0; i < activeList.length; i++) {
        const binding = activeList[i];

        const bindingIsEscape =
          binding.key !== undefined &&
          (Array.isArray(binding.key)
            ? binding.key.some((k) => k.toLowerCase() === 'escape' || k.toLowerCase() === 'esc')
            : binding.key.toLowerCase() === 'escape' || binding.key.toLowerCase() === 'esc');

        if (!shortcutsEnabled && !bindingIsEscape) {
          continue;
        }

        // WCAG 2.1.4: When single-key shortcuts are disabled, skip base-layer unmodified character/sequence bindings
        if (
          disableSingleKeyShortcuts &&
          priority === 'base' &&
          !bindingIsEscape &&
          !binding.modifiers?.ctrlOrMeta &&
          !binding.modifiers?.alt
        ) {
          continue;
        }

        // 1. Check form control typing guard
        if (isInput && !allowInInputs && !binding.allowInInputs) {
          if (!bindingIsEscape || !isEscapeEvent) {
            continue;
          }
        }

        // 2. Check binding enabled flag
        if (binding.enabled !== undefined) {
          const isBindingEnabled =
            typeof binding.enabled === 'function' ? binding.enabled() : binding.enabled;
          if (!isBindingEnabled) continue;
        }

        // 3. Check route awareness
        const targetRoutes = binding.activeRoutes || activeRoutesRef.current;
        if (targetRoutes && targetRoutes.length > 0 && path) {
          const matchesRoute = targetRoutes.some((route) => {
            if (route === '*') return true;
            return path === route || path.startsWith(`${route}/`);
          });
          if (!matchesRoute) continue;
        }

        // 4. Match keys or sequence (supporting e.code for macOS Option/Alt dead-keys)
        let isKeyMatch = false;
        const usesAltModifier = Boolean(binding.modifiers?.alt);
        if (binding.sequence && binding.sequence.length > 0) {
          const seq = binding.sequence.map((k) => k.toLowerCase());
          const buf = sequenceBufferRef.current.keys;
          if (buf.length >= seq.length) {
            const recent = buf.slice(-seq.length);
            isKeyMatch = recent.every((k, idx) => k === seq[idx]);
          }
          if (isKeyMatch) {
            sequenceBufferRef.current.keys = [];
          }
        } else if (binding.key) {
          const keys = Array.isArray(binding.key) ? binding.key : [binding.key];
          isKeyMatch = keys.some((k) => {
            if (k === ' ' || k.toLowerCase() === 'space') {
              return rawKey === ' ' || codeKey === 'Space';
            }
            if (k.length === 1) {
              if (usesAltModifier) {
                if (/^[a-z]$/i.test(k) && codeKey === `Key${k.toUpperCase()}`) return true;
                if (/^[0-9]$/.test(k) && codeKey === `Digit${k}`) return true;
                if (k === '/' && codeKey === 'Slash') return true;
              }
              return rawKey === k || lowerKey === k.toLowerCase();
            }
            return rawKey === k || lowerKey === k.toLowerCase() || codeKey === k;
          });
        }

        if (!isKeyMatch) continue;

        // 4b. Check modifier requirements
        if (binding.modifiers) {
          const { shift, alt, ctrlOrMeta, exact } = binding.modifiers;
          if (shift !== undefined && e.shiftKey !== shift) continue;
          if (alt !== undefined && e.altKey !== alt) continue;
          if (ctrlOrMeta !== undefined && (e.ctrlKey || e.metaKey) !== ctrlOrMeta) continue;
          if (exact) {
            if (shift === undefined && e.shiftKey) continue;
            if (alt === undefined && e.altKey) continue;
            if (ctrlOrMeta === undefined && (e.ctrlKey || e.metaKey)) continue;
          }
        } else if (!bindingIsEscape) {
          // Guard plain single-key shortcuts so OS/browser combos (Ctrl+C, Cmd+R) never misfire
          if (e.ctrlKey || e.metaKey || e.altKey) continue;
        }

        // 5. DISCRETE ACTION GUARD: block infinite OS key-repeat loops
        const isRepeatable = binding.repeatable ?? false;
        if (!isRepeatable && e.repeat) {
          // Discrete key held down: prevent browser default and STOP execution
          if (binding.preventDefault ?? true) {
            e.preventDefault();
          }
          return;
        }

        // 6. CONTINUOUS ACTION RATE-LIMITING: throttle repeats to smooth cadence
        const throttleWindow = binding.throttleMs ?? defaultThrottleMs;
        const now = Date.now();
        const throttleKey = `${rawKey}_${i}`;
        const lastTrigger = lastTriggerTimeMapRef.current.get(throttleKey) || 0;

        if (e.repeat && now - lastTrigger < throttleWindow) {
          if (binding.preventDefault ?? true) {
            e.preventDefault();
          }
          return;
        }

        lastTriggerTimeMapRef.current.set(throttleKey, now);

        if (binding.preventDefault ?? true) {
          e.preventDefault();
        }

        binding.handler(e);
        return;
      }
    };

    const handleKeyUp = (e: KeyboardEvent) => {
      updateModifiersFromEvent(e, true);
    };

    const handleWindowBlur = () => {
      clearModifiers();
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('keyup', handleKeyUp);
    window.addEventListener('blur', handleWindowBlur);

    return () => {
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('keyup', handleKeyUp);
      window.removeEventListener('blur', handleWindowBlur);
    };
  }, [
    enabled,
    defaultThrottleMs,
    priority,
    allowInInputs,
    ignoredTags,
    updateModifiersFromEvent,
    clearModifiers,
  ]);

  return {
    ...modifiers,
    modifiersRef,
    clearModifiers,
  };
}

export interface UsePressAndHoldOptions {
  /** Initial hold delay before continuous auto-repeat begins (default: 300ms) */
  initialDelayMs?: number;
  /** Interval cadence between executions while held down (default: 75ms) */
  intervalMs?: number;
}

/**
 * Reusable press-and-hold auto-repeat hook for UI pointer/touch buttons.
 */
export function usePressAndHold(
  action: () => void,
  { initialDelayMs = 300, intervalMs = 75 }: UsePressAndHoldOptions = {},
) {
  const [isHolding, setIsHolding] = useState(false);
  const actionRef = useRef(action);

  useEffect(() => {
    actionRef.current = action;
  });

  const holdTimerRef = useRef<NodeJS.Timeout | null>(null);
  const holdIntervalRef = useRef<NodeJS.Timeout | null>(null);

  const clearHold = useCallback(() => {
    if (holdTimerRef.current) {
      clearTimeout(holdTimerRef.current);
      holdTimerRef.current = null;
    }
    if (holdIntervalRef.current) {
      clearInterval(holdIntervalRef.current);
      holdIntervalRef.current = null;
    }
    setIsHolding(false);
  }, []);

  const startHold = useCallback(
    (e?: React.PointerEvent | React.MouseEvent) => {
      if (e) {
        e.preventDefault();
      }
      clearHold();
      setIsHolding(true);
      actionRef.current();

      holdTimerRef.current = setTimeout(() => {
        holdIntervalRef.current = setInterval(() => {
          actionRef.current();
        }, intervalMs);
      }, initialDelayMs);
    },
    [clearHold, initialDelayMs, intervalMs],
  );

  useEffect(() => {
    return () => clearHold();
  }, [clearHold]);

  return {
    isHolding,
    startHold,
    clearHold,
    bindProps: {
      onPointerDown: startHold,
      onPointerUp: clearHold,
      onPointerLeave: clearHold,
      onPointerCancel: clearHold,
    },
  };
}
