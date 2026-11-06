'use client';

import { LightboxControllerState } from './lightbox-types';

export interface LightboxHudBadgeProps {
  controller: LightboxControllerState;
}

export function LightboxHudBadge({ controller }: LightboxHudBadgeProps) {
  const { isShiftHeld, isAltHeld, isSpaceHeld, config } = controller;

  if (!config.features.showHudBadge) {
    return null;
  }

  return (
    <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none bg-spruce-950/85 backdrop-blur-sm text-spruce-300 text-[11px] px-3.5 py-1 rounded-full border border-spruce-700/60 shadow-lg whitespace-nowrap flex items-center gap-2 select-none transition-all duration-150 z-20">
      {isShiftHeld ? (
        <>
          <span className="text-amber-400 font-semibold font-mono">[Shift Active]</span>
          <span>Fine Zoom (±{Math.round(config.zoom.fineStep * 100)}%)</span>
          <span className="text-spruce-600">•</span>
          <span>Reverse Rotate</span>
          <span className="text-spruce-600">•</span>
          <span>Turbo Pan (Arrows)</span>
        </>
      ) : isAltHeld ? (
        <>
          <span className="text-amber-400 font-semibold font-mono">[Alt Active]</span>
          <span>Invert Zoom Out</span>
          <span className="text-spruce-600">•</span>
          <span>Click Scale for Max {Math.round(config.zoom.maxScale * 100)}%</span>
        </>
      ) : isSpaceHeld ? (
        <>
          <span className="text-amber-400 font-semibold font-mono">[Space Active]</span>
          <span>Hand / Pan Tool (Drag canvas)</span>
        </>
      ) : (
        <>
          <span><kbd className="font-mono text-white">S</kbd> Scale</span>
          <span className="text-spruce-600">•</span>
          <span><kbd className="font-mono text-white">0 / R</kbd> Reset</span>
          <span className="text-spruce-600">•</span>
          <span><kbd className="font-mono text-white">+/-</kbd> Zoom</span>
          <span className="text-spruce-600">•</span>
          <span><kbd className="font-mono text-white">T</kbd> Rotate</span>
          <span className="text-spruce-600 hidden sm:inline">•</span>
          <span className="hidden sm:inline"><kbd className="font-mono text-white">Drag / Arrows</kbd> Pan</span>
          <span className="text-spruce-600">•</span>
          <span><kbd className="font-mono text-white">Esc</kbd> Close</span>
        </>
      )}
    </div>
  );
}
