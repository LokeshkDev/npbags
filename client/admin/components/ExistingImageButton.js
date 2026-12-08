'use client';

import React, { useState } from 'react';
import dynamic from 'next/dynamic';

const ExistingImageModal = dynamic(
  () => import('./ExistingImageModal').then((m) => m.ExistingImageModal),
  { ssr: false }
);

/**
 * Simple-text trigger button paired with ExistingImageModal.
 * Emits selected image URL string via onUrlSelect(url).
 */
export function ExistingImageButton({
  onUrlSelect,
  selectedUrl = '',
  label = 'Existing Image',
  title = 'Choose from already uploaded images',
  modalTitle = 'Select Existing Image',
  disabled = false,
  className = 'admin-btn admin-btn-outline',
  style
}) {
  const [open, setOpen] = useState(false);

  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => setOpen(true)}
        disabled={disabled}
        title={title}
        style={{ whiteSpace: 'nowrap', ...style }}
      >
        {label}
      </button>

      {open && (
        <ExistingImageModal
          isOpen={open}
          onClose={() => setOpen(false)}
          onSelect={(url) => onUrlSelect?.(url)}
          selectedUrl={selectedUrl}
          title={modalTitle}
        />
      )}
    </>
  );
}

export default ExistingImageButton;
