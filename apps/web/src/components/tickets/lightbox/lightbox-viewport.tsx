'use client';

import { motion } from 'framer-motion';
import { DecryptedAttachmentResult } from '@lib/helpers';
import { LightboxControllerState } from './lightbox-types';

export interface LightboxViewportProps {
  image: DecryptedAttachmentResult;
  controller: LightboxControllerState;
}

export function LightboxViewport({ image, controller }: LightboxViewportProps) {
  const {
    scale,
    rotation,
    x,
    y,
    isSpaceHeld,
    isDraggingRef,
    containerRef,
    config,
    handleWheel,
    handleToggleZoom,
  } = controller;

  const isDragActive = scale > 1 || (config.pan.enableSpaceHandTool && isSpaceHeld);

  return (
    <div
      ref={containerRef}
      onWheel={handleWheel}
      onDoubleClick={handleToggleZoom}
      className="relative flex-1 w-full overflow-hidden bg-spruce-950 flex items-center justify-center p-4 touch-none cursor-default"
    >
      <motion.div
        drag={isDragActive}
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
          cursor: isSpaceHeld ? 'grab' : scale > 1 ? 'grab' : 'zoom-in',
        }}
        whileDrag={{ cursor: 'grabbing' }}
        onDoubleClick={handleToggleZoom}
        className="flex items-center justify-center origin-center select-none"
      >
        <img
          src={image.dataUrl}
          alt={image.fileName}
          draggable={false}
          className="max-h-[74vh] max-w-full object-contain rounded shadow-2xl pointer-events-none"
        />
      </motion.div>
    </div>
  );
}
