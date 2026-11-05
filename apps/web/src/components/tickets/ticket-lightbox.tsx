'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Button } from '@ui/button';
import { formatByteSize, DecryptedAttachmentResult } from '@lib/helpers';

export interface TicketLightboxProps {
  image: DecryptedAttachmentResult | null;
  onClose: () => void;
}

export function TicketLightbox({ image, onClose }: TicketLightboxProps) {
  const [cachedImage, setCachedImage] = useState<DecryptedAttachmentResult | null>(image);

  useEffect(() => {
    if (image) setCachedImage(image);
  }, [image]);

  useEffect(() => {
    if (!image) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [image, onClose]);

  const activeImage = image || cachedImage;
  const isVisible = Boolean(image && activeImage);

  return (
    <AnimatePresence>
      {isVisible && activeImage && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
        >
          {/* Backdrop Scrim */}
          <motion.div
            key="lightbox-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onClose}
            className="absolute inset-0 bg-spruce-950/85 backdrop-blur-sm cursor-pointer z-0"
          />

          {/* Modal Container */}
          <motion.div
            key="lightbox-card"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.94 }}
            transition={{ duration: 0.18, ease: 'easeOut' }}
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 max-w-5xl w-full bg-white dark:bg-spruce-900 border border-spruce-200 dark:border-spruce-800 rounded-xl p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-3 text-xs text-spruce-800 dark:text-spruce-200">
              <div className="flex items-center gap-2 truncate">
                <span className="font-semibold truncate">{activeImage.fileName}</span>
                <span className="text-spruce-500 dark:text-spruce-400">
                  ({formatByteSize(activeImage.originalSize)})
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={onClose}
                className="h-7 text-xs"
              >
                Close Preview
              </Button>
            </div>
            <div className="flex items-center justify-center max-h-[80vh] overflow-auto bg-spruce-100/50 dark:bg-spruce-950 rounded-lg p-2">
              <img
                src={activeImage.dataUrl}
                alt={activeImage.fileName}
                className="max-h-[76vh] w-auto object-contain rounded"
              />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
