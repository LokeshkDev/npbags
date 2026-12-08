'use client';

import React, { useState, useMemo, useCallback } from 'react';

export const DEFAULT_PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

export function usePagination(items = [], initialPageSize = 10) {
  const safeList = Array.isArray(items) ? items : [];
  const [page, setPage] = useState(1);
  const [pageSize, setPageSizeState] = useState(initialPageSize);

  const totalItems = safeList.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const startIndex = (safePage - 1) * pageSize;

  const paginatedItems = useMemo(
    () => safeList.slice(startIndex, startIndex + pageSize),
    [safeList, startIndex, pageSize]
  );

  const setPageSize = useCallback((nextSize) => {
    const parsed = Math.max(1, Number(nextSize) || 10);
    setPageSizeState(parsed);
    setPage(1);
  }, []);

  return {
    page: safePage,
    setPage,
    pageSize,
    setPageSize,
    totalItems,
    totalPages,
    startIndex,
    paginatedItems
  };
}

function buildPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const pages = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) pages.push('ellipsis-left');
  for (let p = left; p <= right; p += 1) {
    pages.push(p);
  }
  if (right < totalPages - 1) pages.push('ellipsis-right');
  pages.push(totalPages);
  return pages;
}

export function PaginationBar({
  page = 1,
  totalItems = 0,
  pageSize = 10,
  onPageChange,
  onPageSizeChange,
  pageSizeOptions = DEFAULT_PAGE_SIZE_OPTIONS,
  itemLabel = 'records',
  compact = false,
  totalPagesOverride = null
}) {
  const totalPages = totalPagesOverride
    ? Math.max(1, Number(totalPagesOverride) || 1)
    : Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const currentPage = Math.min(Math.max(1, page), totalPages);
  const startRow = totalItems === 0 ? 0 : (currentPage - 1) * pageSize + 1;
  const endRow = Math.min(totalItems, currentPage * pageSize);

  const normalizedOptions = useMemo(() => {
    const set = new Set(pageSizeOptions.map(Number).filter(Boolean));
    set.add(Number(pageSize) || 10);
    return Array.from(set).sort((a, b) => a - b);
  }, [pageSizeOptions, pageSize]);

  if (totalItems === 0 && totalPages <= 1) return null;

  const pageNumbers = buildPageNumbers(currentPage, totalPages);

  const btnStyle = (disabled, active = false) => ({
    minWidth: compact ? '28px' : '32px',
    height: compact ? '28px' : '32px',
    padding: compact ? '0 8px' : '0 10px',
    borderRadius: '6px',
    border: active ? '1px solid #065935' : '1px solid #cbd5e1',
    background: active ? '#065935' : disabled ? '#f1f5f9' : '#ffffff',
    color: active ? '#ffffff' : disabled ? '#94a3b8' : '#0f172a',
    fontSize: compact ? '11.5px' : '12px',
    fontWeight: 700,
    cursor: disabled ? 'not-allowed' : 'pointer',
    display: 'inline-flex',
    alignItems: 'center',
    justifyContent: 'center',
    transition: 'all 0.12s ease'
  });

  return (
    <div
      style={{
        display: 'flex',
        flexWrap: 'wrap',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: '10px',
        padding: compact ? '10px 14px' : '12px 18px',
        borderTop: '1px solid #e2e8f0',
        background: '#fafbfc'
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', gap: '12px', flexWrap: 'wrap', fontSize: compact ? '11.5px' : '12.5px', color: '#475569' }}>
        <span>
          Showing <strong>{startRow}</strong>&ndash;<strong>{endRow}</strong> of <strong>{totalItems}</strong> {itemLabel}
        </span>
        {onPageSizeChange && (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: '6px', fontWeight: 600, color: '#334155' }}>
            <span>Show</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value))}
              aria-label={`Rows per page for ${itemLabel}`}
              style={{
                padding: compact ? '3px 8px' : '4px 10px',
                borderRadius: '6px',
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                fontSize: compact ? '11.5px' : '12px',
                fontWeight: 700,
                color: '#0f172a',
                cursor: 'pointer'
              }}
            >
              {normalizedOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '5px', flexWrap: 'wrap' }}>
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => onPageChange(Math.max(1, currentPage - 1))}
          style={btnStyle(currentPage <= 1)}
        >
          &larr; Prev
        </button>

        {pageNumbers.map((item) => {
          if (typeof item !== 'number') {
            return (
              <span key={item} style={{ padding: '0 4px', color: '#64748b', fontSize: '12px', fontWeight: 700 }}>
                ...
              </span>
            );
          }
          const isActive = item === currentPage;
          return (
            <button
              key={item}
              type="button"
              onClick={() => onPageChange(item)}
              aria-current={isActive ? 'page' : undefined}
              style={btnStyle(false, isActive)}
            >
              {item}
            </button>
          );
        })}

        <button
          type="button"
          disabled={currentPage >= totalPages}
          onClick={() => onPageChange(Math.min(totalPages, currentPage + 1))}
          style={btnStyle(currentPage >= totalPages)}
        >
          Next &rarr;
        </button>
      </div>
    </div>
  );
}

export default PaginationBar;
