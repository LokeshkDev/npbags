'use client';

import React from 'react';
import { SideDrawerShell } from '../common/SideDrawerShell';

export function DepartmentFilterDrawer({
  isOpen,
  onClose,
  title,
  sortBy,
  setSortBy,
  departmentCategoryCards,
  activeCategory,
  onClearCategory,
  onSelectCategory,
  productCount
}) {
  return (
    <SideDrawerShell
      isOpen={isOpen}
      onClose={onClose}
      ariaLabel="Category filter and sort"
      footer={
        <>
          <button
            type="button"
            className="btn-drawer-reset"
            onClick={() => {
              setSortBy('recommended');
              onClose();
            }}
          >
            Reset Sort
          </button>
          <button
            type="button"
            className="btn btn-drawer-apply"
            onClick={onClose}
          >
            Apply ({productCount})
          </button>
        </>
      }
    >
      <div className="filter-group">
        <label className="filter-title" htmlFor="dept-mobile-sort">Sort by</label>
        <select
          id="dept-mobile-sort"
          className="sort-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="recommended">Recommended</option>
          <option value="price_asc">Price: Low to High</option>
          <option value="price_desc">Price: High to Low</option>
          <option value="newest">Newest Arrivals</option>
        </select>
      </div>

      <div className="filter-group">
        <span className="filter-title">Categories</span>
        <ul className="filter-list">
          <li>
            <button
              type="button"
              className="btn-reset-filters"
              style={{ color: '#111827', fontSize: '13px', marginBottom: '6px' }}
              onClick={() => {
                onClose();
                onClearCategory();
              }}
            >
              ← All {title} Categories
            </button>
          </li>
          {departmentCategoryCards.map((cat) => {
            const isSelected = activeCategory?.id === cat.id || activeCategory?.parent_id === cat.id;
            return (
              <li key={cat.id}>
                <label className="filter-checkbox">
                  <input
                    type="radio"
                    name="dept-mobile-category"
                    checked={isSelected}
                    onChange={() => {
                      onClose();
                      onSelectCategory(cat.slug);
                    }}
                  />
                  <span style={{ fontWeight: isSelected ? 700 : 500 }}>{cat.name}</span>
                </label>
              </li>
            );
          })}
        </ul>
      </div>
    </SideDrawerShell>
  );
}

export default DepartmentFilterDrawer;
