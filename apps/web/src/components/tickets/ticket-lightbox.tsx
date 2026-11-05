'use client';

import { useState, useEffect, useRef } from 'react';
import { motion, AnimatePresence, useMotionValue, animate } from 'framer-motion';
import { Button } from '@ui/button';
import {
  ZoomIn,
  ZoomOut,
  RotateCw,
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
    animate(x, 0, { type: 'spring', damping: 25, stiffness: 300 });
    animate(y, 0, { type: 'spring', damping: 25, stiffness: 300 });
  };

  const handleReset = () => {
    setScale(1);
    setRotation(0);
    recenterCoordinates();
  };

  useEffect(() => {
    if (image) {
      setCachedImage(image);
      setScale(1);
      setRotation(0);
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
    setRotation((prev) => (prev + 90) % 360);
  };

  // Robust double-click toggle with spam protection (350ms debounce lock)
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

    if (scale > 1 || rotation !== 0) {
      handleReset();
    } else {
      setScale(2);
    }
  };

  useEffect(() => {
    if (!image) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      } else if (e.key === '+' || e.key === '=') {
        handleZoomIn();
      } else if (e.key === '-' || e.key === '_') {
        handleZoomOut();
      } else if (e.key === '0' || e.key.toLowerCase() === 'r') {
        handleReset();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [image, onClose]);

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
                  <span className="sr-only">Zoom Out</span>
                </Button>

                {/* Zoom Percentage / Toggle Button */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleToggleZoom}
                  className="h-8 px-2.5 text-xs font-mono text-spruce-700 dark:text-spruce-300 min-w-[54px]"
                  title="Click to toggle between Fit (100%) and 200%"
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
                  <span className="sr-only">Zoom In</span>
                </Button>

                {/* Reset View */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleReset}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Reset Zoom & Rotation (0 / R)"
                >
                  <Maximize2 className="size-3.5" />
                  <span className="sr-only">Reset Zoom</span>
                </Button>

                {/* Rotate */}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={handleRotate}
                  className="h-8 w-8 p-0 text-spruce-700 dark:text-spruce-300"
                  title="Rotate 90°"
                >
                  <RotateCw className="size-3.5" />
                  <span className="sr-only">Rotate</span>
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
              <div className="absolute bottom-3 left-1/2 -translate-x-1/2 pointer-events-none bg-spruce-900/80 backdrop-blur-sm text-spruce-300 text-[11px] px-3 py-1 rounded-full border border-spruce-700/60 shadow-sm opacity-75 hover:opacity-100 transition-opacity whitespace-nowrap">
                {scale > 1
                  ? 'Double-click or Reset to center • Drag to pan • Scroll to zoom'
                  : 'Double-click to zoom • Scroll to zoom • Esc to close'}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
