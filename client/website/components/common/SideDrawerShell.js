'use client';

import React, { useState, useEffect } from 'react';

export function SideDrawerShell({
  isOpen,
  onClose,
  id,
  ariaLabel = 'Filter and sort',
  title = 'Filter & Sort',
  activeCount = 0,
  children,
  footer
}) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setEntered(false);
      return;
    }
    const frameId = requestAnimationFrame(() => setEntered(true));
    const onKeyDown = (e) => {
      if (e.key === 'Escape') onClose?.();
    };
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    document.addEventListener('keydown', onKeyDown);
    return () => {
      cancelAnimationFrame(frameId);
      document.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
    };
  }, [isOpen, onClose]);

  const visualOpen = isOpen && entered;

  return (
    <>
      <div
        className={`shop-drawer-backdrop ${visualOpen ? 'is-open' : ''}`}
        onClick={onClose}
        aria-hidden="true"
      />
      <aside
        className={`shop-sidebar-drawer ${visualOpen ? 'is-open' : ''}`}
        id={id}
        role="dialog"
        aria-modal="true"
        aria-label={ariaLabel}
      >
        <div className="drawer-header">
          <div className="drawer-title-group">
            <h2>{title}</h2>
            {activeCount > 0 && (
              <span className="drawer-count-badge">{activeCount} active</span>
            )}
          </div>
          <button
            type="button"
            className="btn-drawer-close"
            onClick={onClose}
            aria-label="Close filters"
          >
            ✕
          </button>
        </div>

        <div className="drawer-body">{children}</div>

        {footer && <div className="drawer-footer">{footer}</div>}
      </aside>
    </>
  );
}
