'use client';

import React from 'react';

/**
 * Compact icon-only Filter & Sort triggers rendered inline beside breadcrumbs on mobile.
 */
export function MobileFilterSortButtons({
  onOpenFilter,
  onOpenSort,
  activeFilterCount = 0,
  isSortActive = false
}) {
  return (
    <div className="mobile-crumb-actions">
      <button
        type="button"
        className="mobile-crumb-icon-btn"
        onClick={onOpenFilter}
        aria-label="Open filters"
        title="Filter products"
      >
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <line x1="4" y1="21" x2="4" y2="14" />
          <line x1="4" y1="10" x2="4" y2="3" />
          <line x1="12" y1="21" x2="12" y2="12" />
          <line x1="12" y1="8" x2="12" y2="3" />
          <line x1="20" y1="21" x2="20" y2="16" />
          <line x1="20" y1="12" x2="20" y2="3" />
          <line x1="1" y1="14" x2="7" y2="14" />
          <line x1="9" y1="8" x2="15" y2="8" />
          <line x1="17" y1="16" x2="23" y2="16" />
        </svg>
        {activeFilterCount > 0 && (
          <span className="mobile-crumb-badge">{activeFilterCount}</span>
        )}
      </button>

      <button
        type="button"
        className={`mobile-crumb-icon-btn ${isSortActive ? 'is-active' : ''}`}
        onClick={onOpenSort}
        aria-label="Sort products"
        title="Sort products"
      >
        <svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="m3 16 4 4 4-4" />
          <path d="M7 20V4" />
          <path d="m21 8-4-4-4 4" />
          <path d="M17 4v16" />
        </svg>
      </button>
    </div>
  );
}
