'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useMotionValue, animate } from 'framer-motion';
import { Button } from '@ui/button';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
  RotateCcw,
  Undo2,
  Maximize2,
  Download,
  X,
} from 'lucide-react';
import { formatByteSize, DecryptedAttachmentResult } from '@lib/helpers';

export interface TicketLightboxProps {
  image: DecryptedAttachmentResult | null;
  onClose: () => void;
}

export function TicketLightbox({ image, onClose }: TicketLightboxProps) {
  const [cachedImage, setCachedImage] = useState<DecryptedAttachmentResult | null>(image);
  const [scale, setScale] = useState<number>(1);
  const [rotation, setRotation] = useState<number>(0);
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const isDraggingRef = useRef(false);
  const lastToggleTimeRef = useRef(0);
  const containerRef = useRef<HTMLDivElement>(null);

  // Recenter coordinates smoothly back to (0, 0)
  const recenterCoordinates = () => {
    x.stop();
    y.stop();
    animate(x, 0, { type: 'spring', damping: 25, stiffness: 300 });
    animate(y, 0, { type: 'spring', damping: 25, stiffness: 300 });
  };

  const handleReset = () => {
    setScale(1);
    setRotation(0);
    isDraggingRef.current = false;
    x.stop();
    y.stop();
    x.set(0);
    y.set(0);
    recenterCoordinates();
  };

  useEffect(() => {
    if (image) {
      setCachedImage(image);
      setScale(1);
      setRotation(0);
      isDraggingRef.current = false;
      x.stop();
      y.stop();
      x.set(0);
      y.set(0);
    }
  }, [image, x, y]);

  // Whenever scale zooms back out to 1x or below, automatically snap back to dead center
  useEffect(() => {
    if (scale <= 1) {
      recenterCoordinates();
    }
  }, [scale]);

  const handleZoomIn = () => {
    setScale((prev) => Math.min(Number((prev + 0.25).toFixed(2)), 4));
  };

  const handleZoomOut = () => {
    setScale((prev) => Math.max(Number((prev - 0.25).toFixed(2)), 0.5));
  };

  const handleRotate = () => {
    setRotation((prev) => prev + 90);
  };

  const handleRotateCcw = () => {
    setRotation((prev) => prev - 90);
  };

  // Toggle between Fit (100%) and 200% scale
  const handleScaleToggle = () => {
    if (scale !== 1 || rotation !== 0) {
      handleReset();
    } else {
      setScale(2);
    }
  };

  // Robust double-click toggle with spam protection (350ms debounce lock) on viewport
  const handleToggleZoom = (e?: React.MouseEvent) => {
    if (e) {
      e.stopPropagation();
      e.preventDefault();
    }
    if (isDraggingRef.current) return;

    const now = Date.now();
    // Guard against click-spamming: prevent rapid toggling within 350ms burst
    if (now - lastToggleTimeRef.current < 350) {
      return;
    }
    lastToggleTimeRef.current = now;

    handleScaleToggle();
  };

  // Keyboard shortcut keys: +, -, =, _, 0, R, S, F, Space, T, Escape, Arrow keys
  useEffect(() => {
    if (!image) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      // Do not intercept keystrokes if the user is typing in form controls
      const target = e.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) {
        return;
      }

      const key = e.key;
      const isCtrlOrMeta = e.ctrlKey || e.metaKey;

      if (key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (key === '+' || key === '=' || (isCtrlOrMeta && (key === '+' || key === '='))) {
        e.preventDefault();
        handleZoomIn();
      } else if (key === '-' || key === '_' || (isCtrlOrMeta && (key === '-' || key === '_'))) {
        e.preventDefault();
        handleZoomOut();
      } else if (key === '0' || (isCtrlOrMeta && key === '0') || key.toLowerCase() === 'r') {
        e.preventDefault();
        handleReset();
      } else if (key.toLowerCase() === 's' || key.toLowerCase() === 'f' || key === ' ') {
        e.preventDefault();
        handleScaleToggle();
      } else if (key.toLowerCase() === 't' || key === ']' || key === '[') {
        e.preventDefault();
        if (e.shiftKey || key === '[') {
          handleRotateCcw();
        } else {
          handleRotate();
        }
      } else if (scale > 1) {
        // Arrow keys to pan image when zoomed in
        const panStep = 50;
        if (key === 'ArrowLeft') {
          e.preventDefault();
          x.set(x.get() + panStep);
        } else if (key === 'ArrowRight') {
          e.preventDefault();
          x.set(x.get() - panStep);
        } else if (key === 'ArrowUp') {
          e.preventDefault();
          y.set(y.get() + panStep);
        } else if (key === 'ArrowDown') {
          e.preventDefault();
          y.set(y.get() - panStep);
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [image, onClose, scale, rotation, x, y]);

  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    if (e.deltaY < 0) {
      handleZoomIn();
    } else {
      handleZoomOut();
    }
  };

  const activeImage = image || cachedImage;
  const isVisible = Boolean(image && activeImage);

  return (
    <AnimatePresence>
      {isVisible && activeImage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-[70] flex items-center justify-center p-2 sm:p-4 md:p-6 select-none"
        >
          {/* Backdrop Scrim */}
          <motion.div
            key="lightbox-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-spruce-950/90 backdrop-blur-md cursor-pointer z-0"
          />

          {/* Modal Container */}
          <motion.div
            key="lightbox-card"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 max-w-6xl w-full h-[90vh] flex flex-col bg-white dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800 rounded-xl shadow-2xl overflow-hidden"
          >
            {/* Header Bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-spruce-200 dark:border-spruce-800 bg-spruce-50/70 dark:bg-spruce-950/60 text-spruce-800 dark:text-spruce-200 shrink-0">
              {/* File Info */}
              <div className="flex items-center gap-2 min-w-0 max-w-[280px] sm:max-w-xs truncate">
                <span className="font-semibold text-xs sm:text-sm truncate" title={activeImage.fileName}>
                  {activeImage.fileName}
                </span>
                {activeImage.originalSize && (
                  <span className="text-[11px] text-spruce-500 dark:text-spruce-400 shrink-0">
                    ({formatByteSize(activeImage.originalSize)})
                  </span>
                )}
              </div>

              {/* Zoom & Action Controls */}
              <div className="flex items-center gap-1.5 sm:gap-2">
                {/* Zoom Out */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleZoomOut}
                  disabled={scale <= 0.5}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Zoom Out (-)"
                >
                  <ZoomOut className="size-3.5" />
                  <span className="sr-only">Zoom Out (-)</span>
                </Button>

                {/* Zoom Percentage / Scale Toggle Button */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleScaleToggle}
                  className="h-8 px-2.5 text-xs font-mono text-spruce-700 dark:text-spruce-300 min-w-[54px]"
                  title="Scale Toggle: Fit (100%) / 200% (S / Space)"
                >
                  {Math.round(scale * 100)}%
                </Button>

                {/* Zoom In */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleZoomIn}
                  disabled={scale >= 4}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Zoom In (+)"
                >
                  <ZoomIn className="size-3.5" />
                  <span className="sr-only">Zoom In (+)</span>
                </Button>

                {/* Rotate Left (Counter-Clockwise) */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRotateCcw}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Rotate 90° Left (Shift+T / [)"
                >
                  <RotateCcw className="size-3.5" />
                  <span className="sr-only">Rotate Left (Shift+T / [)</span>
                </Button>

                {/* Rotate Right (Clockwise) */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRotate}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Rotate 90° Right (T / ])"
                >
                  <RotateCw className="size-3.5" />
                  <span className="sr-only">Rotate Right (T / ])</span>
                </Button>

                {/* Reset View */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Reset Zoom, Rotation & Pan (0 / R)"
                >
                  <Undo2 className="size-3.5" />
                  <span className="sr-only">Reset Zoom & Rotation (0 / R)</span>
                </Button>

                <div className="h-4 w-px bg-spruce-300 dark:bg-spruce-700 mx-1 hidden sm:block" />

                {/* Download */}
                <a
                  href={activeImage.dataUrl}
                  download={activeImage.fileName || 'attachment.png'}
                  className="inline-flex items-center justify-center h-8 px-2.5 rounded-md border border-spruce-300 dark:border-spruce-700 bg-transparent text-xs font-medium text-spruce-700 dark:text-spruce-300 hover:bg-spruce-100 dark:hover:bg-spruce-800 transition-colors"
                  title="Download Image"
                >
                  <Download className="size-3.5 sm:mr-1.5" />
                  <span className="hidden sm:inline">Download</span>
                </a>

                {/* Close Preview */}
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

            {/* Interactive Image Viewport */}
            <div
              ref={containerRef}
              onWheel={handleWheel}
              onDoubleClick={handleToggleZoom}
              className="relative flex-1 w-full overflow-hidden bg-spruce-950 flex items-center justify-center p-4 touch-none cursor-default"
            >
              <motion.div
                drag={scale > 1}
                dragMomentum={false}
                onDragStart={() => {
                  isDraggingRef.current = true;
                }}
                onDragEnd={() => {
                  setTimeout(() => {
                    isDraggingRef.current = false;
                  }, 120);
                }}
                onPointerUp={() => {
                  setTimeout(() => {
                    isDraggingRef.current = false;
                  }, 120);
                }}
                animate={{ scale, rotate: rotation }}
                transition={{ type: 'spring', damping: 25, stiffness: 300 }}
                style={{
                  x,
                  y,
                  cursor: scale > 1 ? 'grab' : 'zoom-in',
                }}
                whileDrag={{ cursor: 'grabbing' }}
                onDoubleClick={handleToggleZoom}
                className="flex items-center justify-center origin-center select-none"
              >
                <img
                  src={activeImage.dataUrl}
                  alt={activeImage.fileName}
                  draggable={false}
                  className="max-h-[74vh] max-w-full object-contain rounded shadow-2xl pointer-events-none"
                />
              </motion.div>

              {/* Bottom Instructions Badge */}
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none bg-spruce-950/85 backdrop-blur-sm text-spruce-300 text-[11px] px-3.5 py-1 rounded-full border border-spruce-700/60 shadow-lg whitespace-nowrap flex items-center gap-2 select-none">
                <span><kbd className="font-mono text-white">S</kbd> Scale</span>
                <span className="text-spruce-600">•</span>
                <span><kbd className="font-mono text-white">0 / R</kbd> Reset</span>
                <span className="text-spruce-600">•</span>
                <span><kbd className="font-mono text-white">+/-</kbd> Zoom</span>
                <span className="text-spruce-600">•</span>
                <span><kbd className="font-mono text-white">T</kbd> Rotate</span>
                <span className="text-spruce-600 hidden sm:inline">•</span>
                <span className="hidden sm:inline"><kbd className="font-mono text-white">Drag</kbd> Pan</span>
                <span className="text-spruce-600">•</span>
                <span><kbd className="font-mono text-white">Esc</kbd> Close</span>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
