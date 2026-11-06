import { DecryptedAttachmentResult } from '@lib/helpers';

export interface LightboxZoomConfig {
  minScale: number;
  maxScale: number;
  defaultScale: number;
  normalStep: number;
  fineStep: number;
  toggleScale: number;
  wheelStep: number;
  wheelFineStep: number;
  repeatThrottleMs: number;
  holdInitialDelayMs: number;
  holdIntervalMs: number;
}

export interface LightboxPanConfig {
  normalStep: number;
  turboStep: number;
  enableSpaceHandTool: boolean;
}

export interface LightboxRotationConfig {
  step: number;
  enableContinuous: boolean;
}

export interface LightboxFeaturesConfig {
  allowZoom: boolean;
  allowRotate: boolean;
  allowReset: boolean;
  allowDownload: boolean;
  showHudBadge: boolean;
}

export interface LightboxControlsConfig {
  zoom: LightboxZoomConfig;
  pan: LightboxPanConfig;
  rotation: LightboxRotationConfig;
  features: LightboxFeaturesConfig;
}

export const DEFAULT_LIGHTBOX_CONFIG: LightboxControlsConfig = {
  zoom: {
    minScale: 0.5,
    maxScale: 4.0,
    defaultScale: 1.0,
    normalStep: 0.25,
    fineStep: 0.1,
    toggleScale: 2.0,
    wheelStep: 0.25,
    wheelFineStep: 0.05,
    repeatThrottleMs: 70,
    holdInitialDelayMs: 300,
    holdIntervalMs: 75,
  },
  pan: {
    normalStep: 50,
    turboStep: 120,
    enableSpaceHandTool: true,
  },
  rotation: {
    step: 90,
    enableContinuous: true,
  },
  features: {
    allowZoom: true,
    allowRotate: true,
    allowReset: true,
    allowDownload: true,
    showHudBadge: true,
  },
};

export interface LightboxControllerState {
  scale: number;
  rotation: number;
  x: any; // MotionValue<number>
  y: any; // MotionValue<number>
  isShiftHeld: boolean;
  isAltHeld: boolean;
  isSpaceHeld: boolean;
  isDraggingRef: React.MutableRefObject<boolean>;
  containerRef: React.RefObject<HTMLDivElement | null>;
  config: LightboxControlsConfig;
  zoomIn: (e?: React.MouseEvent | KeyboardEvent) => void;
  zoomOut: (e?: React.MouseEvent | KeyboardEvent) => void;
  rotateCw: (e?: React.MouseEvent | KeyboardEvent) => void;
  rotateCcw: (e?: React.MouseEvent | KeyboardEvent) => void;
  toggleScale: (e?: React.MouseEvent | KeyboardEvent) => void;
  reset: () => void;
  startHoldZoomIn: (e?: React.PointerEvent) => void;
  clearHoldZoomIn: () => void;
  startHoldZoomOut: (e?: React.PointerEvent) => void;
  clearHoldZoomOut: () => void;
  handleWheel: (e: React.WheelEvent) => void;
  handleToggleZoom: (e?: React.MouseEvent) => void;
}
