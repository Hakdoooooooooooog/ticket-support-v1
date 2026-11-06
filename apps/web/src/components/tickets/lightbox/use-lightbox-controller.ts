'use client';

import { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { useMotionValue, animate } from 'framer-motion';
import { useKeyHoldRateLimit, usePressAndHold } from '@hooks/use-key-hold-rate-limit';
import { useShortcutsStore } from '@store/shortcuts.store';
import {
  LightboxControlsConfig,
  DEFAULT_LIGHTBOX_CONFIG,
  LightboxControllerState,
} from './lightbox-types';
import { DecryptedAttachmentResult } from '@lib/helpers';

export interface UseLightboxControllerOptions {
  image: DecryptedAttachmentResult | null;
  onClose: () => void;
  configOverrides?: Partial<LightboxControlsConfig>;
}

export function useLightboxController({
  image,
  onClose,
  configOverrides,
}: UseLightboxControllerOptions): LightboxControllerState {
  const storeSettings = useShortcutsStore((state) => state.lightboxConfig);
  const globalThrottleMs = useShortcutsStore((state) => state.keyRepeatThrottleMs);
  const globalHoldDelay = useShortcutsStore((state) => state.holdInitialDelayMs);
  const globalHoldInterval = useShortcutsStore((state) => state.holdIntervalMs);

  // Deeply merge default config + store customized preferences + caller config overrides
  const config = useMemo<LightboxControlsConfig>(() => {
    return {
      zoom: {
        ...DEFAULT_LIGHTBOX_CONFIG.zoom,
        normalStep: storeSettings.normalZoomStep ?? DEFAULT_LIGHTBOX_CONFIG.zoom.normalStep,
        fineStep: storeSettings.fineZoomStep ?? DEFAULT_LIGHTBOX_CONFIG.zoom.fineStep,
        repeatThrottleMs: globalThrottleMs ?? DEFAULT_LIGHTBOX_CONFIG.zoom.repeatThrottleMs,
        holdInitialDelayMs: globalHoldDelay ?? DEFAULT_LIGHTBOX_CONFIG.zoom.holdInitialDelayMs,
        holdIntervalMs: globalHoldInterval ?? DEFAULT_LIGHTBOX_CONFIG.zoom.holdIntervalMs,
        ...configOverrides?.zoom,
      },
      pan: {
        ...DEFAULT_LIGHTBOX_CONFIG.pan,
        normalStep: storeSettings.normalPanStep ?? DEFAULT_LIGHTBOX_CONFIG.pan.normalStep,
        turboStep: storeSettings.turboPanStep ?? DEFAULT_LIGHTBOX_CONFIG.pan.turboStep,
        ...configOverrides?.pan,
      },
      rotation: {
        ...DEFAULT_LIGHTBOX_CONFIG.rotation,
        step: storeSettings.rotationStep ?? DEFAULT_LIGHTBOX_CONFIG.rotation.step,
        ...configOverrides?.rotation,
      },
      features: {
        ...DEFAULT_LIGHTBOX_CONFIG.features,
        showHudBadge: storeSettings.showHudBadge ?? DEFAULT_LIGHTBOX_CONFIG.features.showHudBadge,
        ...configOverrides?.features,
      },
    };
  }, [storeSettings, globalThrottleMs, globalHoldDelay, globalHoldInterval, configOverrides]);

  const [scale, setScale] = useState<number>(config.zoom.defaultScale);
  const [rotation, setRotation] = useState<number>(0);

  const x = useMotionValue(0);
  const y = useMotionValue(0);

  const scaleRef = useRef(scale);
  const rotationRef = useRef(rotation);

  useEffect(() => {
    scaleRef.current = scale;
    rotationRef.current = rotation;
  }, [scale, rotation]);

  const isDraggingRef = useRef(false);
  const lastToggleTimeRef = useRef(0);
  const containerRef = useRef<HTMLDivElement | null>(null);

  // Smoothly recenter coordinates to (0, 0)
  const recenterCoordinates = useCallback(() => {
    x.stop();
    y.stop();
    animate(x, 0, { type: 'spring', damping: 25, stiffness: 300 });
    animate(y, 0, { type: 'spring', damping: 25, stiffness: 300 });
  }, [x, y]);

  // Full reset: 1x scale, 0° rotation, (0, 0) coords
  const reset = useCallback(() => {
    setScale(1);
    scaleRef.current = 1;
    setRotation(0);
    rotationRef.current = 0;
    isDraggingRef.current = false;
    x.stop();
    y.stop();
    x.set(0);
    y.set(0);
    recenterCoordinates();
  }, [x, y, recenterCoordinates]);

  // Reset when a new image attachment is opened
  useEffect(() => {
    if (image) {
      setScale(1);
      scaleRef.current = 1;
      setRotation(0);
      rotationRef.current = 0;
      isDraggingRef.current = false;
      x.stop();
      y.stop();
      x.set(0);
      y.set(0);
    }
  }, [image, x, y]);

  // Zoom Out handler
  const zoomOut = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    const shift = e?.shiftKey ?? modifiersRef.current.isShiftHeld;
    const step = shift ? config.zoom.fineStep : config.zoom.normalStep;
    setScale((prev) => {
      const next = Math.max(Number((prev - step).toFixed(2)), config.zoom.minScale);
      scaleRef.current = next;
      return next;
    });
  }, [config.zoom.fineStep, config.zoom.normalStep, config.zoom.minScale]);

  // Zoom In handler (inverts to zoom out with Alt)
  const zoomIn = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    const alt = e?.altKey ?? modifiersRef.current.isAltHeld;
    if (alt) {
      zoomOut(e);
      return;
    }
    const shift = e?.shiftKey ?? modifiersRef.current.isShiftHeld;
    const step = shift ? config.zoom.fineStep : config.zoom.normalStep;
    setScale((prev) => {
      const next = Math.min(Number((prev + step).toFixed(2)), config.zoom.maxScale);
      scaleRef.current = next;
      return next;
    });
  }, [config.zoom.fineStep, config.zoom.normalStep, config.zoom.maxScale, zoomOut]);

  // Rotate Right (CW) (inverts to CCW with Shift)
  const rotateCw = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    const shift = e?.shiftKey ?? modifiersRef.current.isShiftHeld;
    const angle = config.rotation.step;
    setRotation((prev) => {
      const next = shift ? prev - angle : prev + angle;
      rotationRef.current = next;
      return next;
    });
  }, [config.rotation.step]);

  // Rotate Left (CCW) (inverts to CW with Shift)
  const rotateCcw = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    const shift = e?.shiftKey ?? modifiersRef.current.isShiftHeld;
    const angle = config.rotation.step;
    setRotation((prev) => {
      const next = shift ? prev + angle : prev - angle;
      rotationRef.current = next;
      return next;
    });
  }, [config.rotation.step]);

  // Toggle Scale: Fit (100%) <-> 200%; with Alt snaps straight to maximum 400%
  const toggleScale = useCallback((e?: React.MouseEvent | KeyboardEvent) => {
    const alt = e?.altKey ?? modifiersRef.current.isAltHeld;
    if (alt) {
      setScale(config.zoom.maxScale);
      scaleRef.current = config.zoom.maxScale;
      return;
    }
    if (scaleRef.current !== 1 || rotationRef.current !== 0) {
      reset();
    } else {
      setScale(config.zoom.toggleScale);
      scaleRef.current = config.zoom.toggleScale;
    }
  }, [config.zoom.maxScale, config.zoom.toggleScale, reset]);

  // Double click with 350ms spam lock
  const handleToggleZoom = useCallback((e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (isDraggingRef.current) return;
    const now = Date.now();
    if (now - lastToggleTimeRef.current < 350) return;
    lastToggleTimeRef.current = now;
    toggleScale(e);
  }, [toggleScale]);

  // Pointer press-and-hold auto-repeat for toolbar buttons
  const { startHold: startHoldZoomIn, clearHold: clearHoldZoomIn } = usePressAndHold(
    () => zoomIn(),
    {
      initialDelayMs: config.zoom.holdInitialDelayMs,
      intervalMs: config.zoom.holdIntervalMs,
    },
  );

  const { startHold: startHoldZoomOut, clearHold: clearHoldZoomOut } = usePressAndHold(
    () => zoomOut(),
    {
      initialDelayMs: config.zoom.holdInitialDelayMs,
      intervalMs: config.zoom.holdIntervalMs,
    },
  );

  // Wheel zoom handler
  const handleWheel = useCallback((e: React.WheelEvent) => {
    e.preventDefault();
    const isFine = e.shiftKey || modifiersRef.current.isShiftHeld;
    const isFast = e.ctrlKey || e.metaKey;
    const step = isFine
      ? config.zoom.wheelFineStep
      : isFast
      ? config.zoom.normalStep * 2
      : config.zoom.wheelStep;

    if (e.deltaY < 0) {
      setScale((prev) => {
        const next = Math.min(Number((prev + step).toFixed(2)), config.zoom.maxScale);
        scaleRef.current = next;
        return next;
      });
    } else {
      setScale((prev) => {
        const next = Math.max(Number((prev - step).toFixed(2)), config.zoom.minScale);
        scaleRef.current = next;
        return next;
      });
    }
  }, [
    config.zoom.wheelFineStep,
    config.zoom.wheelStep,
    config.zoom.normalStep,
    config.zoom.maxScale,
    config.zoom.minScale,
  ]);

  // Setup useKeyHoldRateLimit with top-most priority 'lightbox'
  const {
    isShiftHeld,
    isAltHeld,
    isSpaceHeld,
    modifiersRef,
  } = useKeyHoldRateLimit({
    enabled: Boolean(image),
    priority: 'lightbox', // Overrides background page and drawer shortcuts
    defaultThrottleMs: config.zoom.repeatThrottleMs,
    shortcuts: [
      {
        key: 'Escape',
        repeatable: false,
        handler: () => onClose(),
      },
      {
        key: ['0', 'r'],
        repeatable: false,
        handler: () => reset(),
      },
      {
        key: ['s', 'f'],
        repeatable: false,
        handler: (e) => toggleScale(e),
      },
      {
        key: ' ',
        repeatable: false,
        handler: (e) => {
          if (!isDraggingRef.current) {
            toggleScale(e);
          }
        },
      },
      {
        key: ['t', ']'],
        repeatable: false,
        handler: (e) => {
          if (e.shiftKey || modifiersRef.current.isShiftHeld) {
            rotateCcw(e);
          } else {
            rotateCw(e);
          }
        },
      },
      {
        key: '[',
        repeatable: false,
        handler: (e) => rotateCcw(e),
      },
      {
        key: ['+', '='],
        repeatable: true,
        throttleMs: config.zoom.repeatThrottleMs,
        handler: (e) => zoomIn(e),
      },
      {
        key: ['-', '_'],
        repeatable: true,
        throttleMs: config.zoom.repeatThrottleMs,
        handler: (e) => zoomOut(e),
      },
      {
        key: 'ArrowLeft',
        repeatable: true,
        throttleMs: 50,
        handler: (e) => {
          if (scaleRef.current > 1 || modifiersRef.current.isSpaceHeld) {
            const step = e.shiftKey || modifiersRef.current.isShiftHeld ? config.pan.turboStep : config.pan.normalStep;
            x.set(x.get() + step);
          }
        },
      },
      {
        key: 'ArrowRight',
        repeatable: true,
        throttleMs: 50,
        handler: (e) => {
          if (scaleRef.current > 1 || modifiersRef.current.isSpaceHeld) {
            const step = e.shiftKey || modifiersRef.current.isShiftHeld ? config.pan.turboStep : config.pan.normalStep;
            x.set(x.get() - step);
          }
        },
      },
      {
        key: 'ArrowUp',
        repeatable: true,
        throttleMs: 50,
        handler: (e) => {
          if (scaleRef.current > 1 || modifiersRef.current.isSpaceHeld) {
            const step = e.shiftKey || modifiersRef.current.isShiftHeld ? config.pan.turboStep : config.pan.normalStep;
            y.set(y.get() + step);
          }
        },
      },
      {
        key: 'ArrowDown',
        repeatable: true,
        throttleMs: 50,
        handler: (e) => {
          if (scaleRef.current > 1 || modifiersRef.current.isSpaceHeld) {
            const step = e.shiftKey || modifiersRef.current.isShiftHeld ? config.pan.turboStep : config.pan.normalStep;
            y.set(y.get() - step);
          }
        },
      },
    ],
  });

  // Snap back to center on scale <= 1 unless holding space
  useEffect(() => {
    if (scale <= 1 && !isSpaceHeld) {
      recenterCoordinates();
    }
  }, [scale, isSpaceHeld, recenterCoordinates]);

  return {
    scale,
    rotation,
    x,
    y,
    isShiftHeld,
    isAltHeld,
    isSpaceHeld,
    isDraggingRef,
    containerRef,
    config,
    zoomIn,
    zoomOut,
    rotateCw,
    rotateCcw,
    toggleScale,
    reset,
    startHoldZoomIn,
    clearHoldZoomIn,
    startHoldZoomOut,
    clearHoldZoomOut,
    handleWheel,
    handleToggleZoom,
  };
}
