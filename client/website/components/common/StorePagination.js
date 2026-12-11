'use client';

import React, { useMemo } from 'react';

export const DEFAULT_STORE_PAGE_SIZE = 10;
export const STORE_PAGE_SIZE_OPTIONS = [10, 20, 40, 60];

export function slicePaginatedItems(items = [], currentPage = 1, pageSize = DEFAULT_STORE_PAGE_SIZE) {
  const list = Array.isArray(items) ? items : [];
  const safeSize = Math.max(1, Number(pageSize) || DEFAULT_STORE_PAGE_SIZE);
  const totalItems = list.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const safePage = Math.min(Math.max(1, Number(currentPage) || 1), totalPages);
  const startIndex = (safePage - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);
  return {
    pagedItems: list.slice(startIndex, endIndex),
    totalItems,
    totalPages,
    safePage,
    startIndex,
    endIndex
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

export function StorePagination({
  totalItems = 0,
  currentPage = 1,
  pageSize = DEFAULT_STORE_PAGE_SIZE,
  onPageChange,
  onPageSizeChange,
  itemLabel = 'products',
  pageSizeOptions = STORE_PAGE_SIZE_OPTIONS
}) {
  const totalPages = Math.max(1, Math.ceil(totalItems / Math.max(1, pageSize)));
  const safePage = Math.min(Math.max(1, currentPage), totalPages);
  const startItem = totalItems === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const endItem = Math.min(safePage * pageSize, totalItems);

  const pageTokens = useMemo(
    () => buildPageNumbers(safePage, totalPages),
    [safePage, totalPages]
  );

  if (totalItems === 0) return null;

  return (
    <nav className="store-pagination" aria-label="Catalog pagination">
      <div className="store-pagination__meta">
        <span className="store-pagination__summary">
          Showing <strong>{startItem}&ndash;{endItem}</strong> of <strong>{totalItems}</strong> {itemLabel}
        </span>

        {typeof onPageSizeChange === 'function' && (
          <label className="store-pagination__size">
            <span>Show</span>
            <select
              value={pageSize}
              onChange={(e) => onPageSizeChange(Number(e.target.value) || DEFAULT_STORE_PAGE_SIZE)}
              aria-label="Products per page"
            >
              {pageSizeOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {totalPages > 1 && (
        <div className="store-pagination__controls">
          <button
            type="button"
            className="store-pagination__btn store-pagination__nav"
            onClick={() => onPageChange(safePage - 1)}
            disabled={safePage <= 1}
            aria-label="Previous page"
          >
            &larr; Prev
          </button>

          <div className="store-pagination__pages">
            {pageTokens.map((token) =>
              typeof token === 'string' ? (
                <span key={token} className="store-pagination__ellipsis" aria-hidden="true">
                  &hellip;
                </span>
              ) : (
                <button
                  key={token}
                  type="button"
                  className={`store-pagination__btn ${token === safePage ? 'is-active' : ''}`}
                  onClick={() => onPageChange(token)}
                  aria-current={token === safePage ? 'page' : undefined}
                  aria-label={`Page ${token}`}
                >
                  {token}
                </button>
              )
            )}
          </div>

          <button
            type="button"
            className="store-pagination__btn store-pagination__nav"
            onClick={() => onPageChange(safePage + 1)}
            disabled={safePage >= totalPages}
            aria-label="Next page"
          >
            Next &rarr;
          </button>
        </div>
      )}
    </nav>
  );
}

export default StorePagination;
