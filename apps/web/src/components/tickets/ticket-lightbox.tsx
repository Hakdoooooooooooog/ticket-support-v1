'use client';

import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DecryptedAttachmentResult } from '@lib/helpers';
import {
  LightboxControlsConfig,
  DEFAULT_LIGHTBOX_CONFIG,
} from './lightbox/lightbox-types';
import { useLightboxController } from './lightbox/use-lightbox-controller';
import { LightboxToolbar } from './lightbox/lightbox-toolbar';
import { LightboxViewport } from './lightbox/lightbox-viewport';
import { LightboxHudBadge } from './lightbox/lightbox-hud-badge';

export interface TicketLightboxProps {
  image: DecryptedAttachmentResult | null;
  onClose: () => void;
  config?: Partial<LightboxControlsConfig>;
  customActions?: React.ReactNode;
}

export function TicketLightbox({
  image,
  onClose,
  config,
  customActions,
}: TicketLightboxProps) {
  const [cachedImage, setCachedImage] = useState<DecryptedAttachmentResult | null>(image);

  useEffect(() => {
    if (image) {
      setCachedImage(image);
    }
  }, [image]);

  const controller = useLightboxController({
    image,
    onClose,
    configOverrides: config,
  });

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
            {/* Modular Header Toolbar */}
            <LightboxToolbar
              image={activeImage}
              controller={controller}
              onClose={onClose}
              customActions={customActions}
            />

            {/* Modular Interactive Image Viewport */}
            <div className="relative flex-1 w-full overflow-hidden flex flex-col">
              <LightboxViewport
                image={activeImage}
                controller={controller}
              />

              {/* Dynamic Bottom HUD Instructions Badge */}
              <LightboxHudBadge controller={controller} />
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}

// Export modular subcomponents and configurations for extensibility and testing
export {
  useLightboxController,
  DEFAULT_LIGHTBOX_CONFIG,
  LightboxToolbar,
  LightboxViewport,
  LightboxHudBadge,
};
export type { LightboxControlsConfig };
