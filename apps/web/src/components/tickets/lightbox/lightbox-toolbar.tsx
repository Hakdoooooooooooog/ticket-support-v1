'use client';

import { Button } from '@ui/button';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  RotateCcw,
  Undo2,
  Download,
  X,
} from 'lucide-react';
import { formatByteSize, isSafeImageDataUrl, DecryptedAttachmentResult } from '@lib/helpers';
import { LightboxControllerState } from './lightbox-types';

export interface LightboxToolbarProps {
  image: DecryptedAttachmentResult;
  controller: LightboxControllerState;
  onClose: () => void;
  customActions?: React.ReactNode;
}

export function LightboxToolbar({
  image,
  controller,
  onClose,
  customActions,
}: LightboxToolbarProps) {
  const {
    scale,
    isShiftHeld,
    isAltHeld,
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
    config,
  } = controller;

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60 text-spruce-800 dark:text-spruce-200 shrink-0">
      {/* File Info */}
      <div className="flex items-center gap-2 min-w-0 max-w-[280px] sm:max-w-xs truncate">
        <span className="font-semibold text-xs sm:text-sm truncate" title={image.fileName}>
          {image.fileName}
        </span>
        {image.originalSize && (
          <span className="text-[11px] text-spruce-500 dark:text-spruce-400 shrink-0">
            ({formatByteSize(image.originalSize)})
          </span>
        )}
      </div>

      {/* Zoom & Action Controls */}
      <div className="flex items-center gap-1.5 sm:gap-2">
        {/* Zoom Out */}
        {config.features.allowZoom && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={zoomOut}
            onPointerDown={startHoldZoomOut}
            onPointerUp={clearHoldZoomOut}
            onPointerLeave={clearHoldZoomOut}
            onPointerCancel={clearHoldZoomOut}
            disabled={scale <= config.zoom.minScale}
            className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300 active:scale-95 transition-transform"
            title={
              isShiftHeld
                ? `Fine Zoom Out (-${config.zoom.fineStep.toFixed(2)}x) [Shift held]`
                : 'Zoom Out (-) • Hold to repeat • Hold Shift: Fine'
            }
          >
            <ZoomOut className="size-3.5" />
            <span className="sr-only">Zoom Out (-)</span>
          </Button>
        )}

        {/* Zoom Percentage / Scale Toggle */}
        {config.features.allowZoom && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={toggleScale}
            className={`h-8 px-2.5 text-xs font-mono min-w-[54px] transition-colors ${
              isAltHeld
                ? 'border-amber-500 text-amber-500 dark:text-amber-400 bg-amber-50/50 dark:bg-amber-950/30'
                : 'text-spruce-700 dark:text-spruce-300'
            }`}
            title={
              isAltHeld
                ? `Snap to Max ${Math.round(config.zoom.maxScale * 100)}% [Alt held]`
                : 'Scale Toggle: Fit (100%) / 200% (S / Space) • Hold Alt: Snap to Max'
            }
          >
            {Math.round(scale * 100)}%
          </Button>
        )}

        {/* Zoom In */}
        {config.features.allowZoom && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={zoomIn}
            onPointerDown={startHoldZoomIn}
            onPointerUp={clearHoldZoomIn}
            onPointerLeave={clearHoldZoomIn}
            onPointerCancel={clearHoldZoomIn}
            disabled={scale >= config.zoom.maxScale}
            className={`h-8 w-8 p-0 active:scale-95 transition-transform ${
              isAltHeld
                ? 'border-amber-500 text-amber-500 dark:text-amber-400'
                : isShiftHeld
                ? 'border-spruce-400 dark:border-spruce-600 text-spruce-900 dark:text-spruce-100'
                : 'text-spruce-700 dark:text-spruce-300'
            }`}
            title={
              isAltHeld
                ? 'Invert to Zoom Out [Alt held]'
                : isShiftHeld
                ? `Fine Zoom In (+${config.zoom.fineStep.toFixed(2)}x) [Shift held]`
                : 'Zoom In (+) • Hold to repeat • Hold Shift: Fine • Hold Alt: Invert'
            }
          >
            <ZoomIn className="size-3.5" />
            <span className="sr-only">Zoom In (+)</span>
          </Button>
        )}

        {/* Rotate Left (CCW) */}
        {config.features.allowRotate && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={rotateCcw}
            className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
            title={
              isShiftHeld
                ? 'Rotate 90° Right (Clockwise) [Shift held]'
                : 'Rotate 90° Left (Shift+T / [)'
            }
          >
            <RotateCcw className="size-3.5" />
            <span className="sr-only">Rotate Left (Shift+T / [)</span>
          </Button>
        )}

        {/* Rotate Right (CW) */}
        {config.features.allowRotate && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={rotateCw}
            className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
            title={
              isShiftHeld
                ? 'Rotate 90° Left (Counter-Clockwise) [Shift held]'
                : 'Rotate 90° Right (T / ]) • Hold Shift: Reverse'
            }
          >
            <RotateCw className="size-3.5" />
            <span className="sr-only">Rotate Right (T / ])</span>
          </Button>
        )}

        {/* Reset View */}
        {config.features.allowReset && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={reset}
            className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
            title="Reset Zoom, Rotation & Pan (0 / R)"
          >
            <Undo2 className="size-3.5" />
            <span className="sr-only">Reset Zoom & Rotation (0 / R)</span>
          </Button>
        )}

        {/* Custom Actions Slot if provided */}
        {customActions}

        <div className="h-4 w-px bg-spruce-300 dark:bg-spruce-700 mx-1 hidden sm:block" />

        {/* Download Link */}
        {config.features.allowDownload && isSafeImageDataUrl(image.dataUrl) && (
          <a
            href={image.dataUrl}
            download={image.fileName || 'attachment.png'}
            rel="noopener noreferrer"
            className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-spruce-300 dark:border-spruce-700 bg-transparent text-xs font-medium text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
            title="Download Image"
          >
            <Download className="size-3.5 sm:mr-1.5" />
            <span className="hidden sm:inline">Download</span>
          </a>
        )}

        {/* Close Button */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onClose}
          className="h-8 px-2.5 text-xs text-spruce-700 dark:text-spruce-300"
          title="Close (Esc)"
        >
          <X className="size-3.5 sm:mr-1" />
          <span className="hidden sm:inline">Close</span>
        </Button>
      </div>
    </div>
  );
}
