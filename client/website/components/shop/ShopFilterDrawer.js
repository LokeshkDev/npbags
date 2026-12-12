'use client';

import React from 'react';
import { SideDrawerShell } from '../common/SideDrawerShell';

export function ShopFilterDrawer({
  isOpen,
  onClose,
  activeFilterCount,
  sortBy,
  setSortBy,
  categories,
  productsCount,
  loading,
  selectedCategory,
  setSelectedCategory,
  priceRange,
  setPriceRange,
  availability,
  setAvailability,
  availableColors,
  selectedColor,
  setSelectedColor,
  hasActiveFilters,
  clearAllFilters,
  filteredCount
}) {
  return (
    <SideDrawerShell
      isOpen={isOpen}
      onClose={onClose}
      id="shop-sidebar-drawer"
      ariaLabel="Product filters and sorting"
      activeCount={activeFilterCount}
      footer={
        <>
          <button
            type="button"
            className="btn-drawer-reset"
            onClick={clearAllFilters}
            disabled={!hasActiveFilters}
          >
            Reset All
          </button>
          <button
            type="button"
            className="btn btn-drawer-apply"
            onClick={onClose}
          >
            Apply Filters ({filteredCount})
          </button>
        </>
      }
    >
      <div className="filter-group">
        <label className="filter-title" htmlFor="sort-by-select">Sort by</label>
        <select
          id="sort-by-select"
          className="sort-select"
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value)}
        >
          <option value="featured">Featured / Bestselling</option>
          <option value="price-low">Price: Low to High</option>
          <option value="price-high">Price: High to Low</option>
          <option value="rating">Highest Customer Rating</option>
          <option value="newest">Newest Arrivals</option>
        </select>
      </div>

      <div className="filter-group">
        <span className="filter-title">Collections</span>
        <ul className="filter-list">
          <li>
            <label className="filter-checkbox">
              <input
                type="radio"
                name="category-filter"
                value="all"
                checked={selectedCategory === 'all'}
                onChange={() => {
                  setSelectedCategory('all');
                  onClose();
                }}
              />
              <span style={{ fontWeight: 600 }}>All Collections</span>
              <span className="count">({productsCount})</span>
            </label>
          </li>
          {loading ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', padding: '6px 0' }}>
              <div className="shop-skeleton-shimmer" style={{ height: 16, width: '75%', borderRadius: 4 }} />
              <div className="shop-skeleton-shimmer" style={{ height: 16, width: '85%', borderRadius: 4 }} />
              <div className="shop-skeleton-shimmer" style={{ height: 16, width: '60%', borderRadius: 4 }} />
            </div>
          ) : (
            categories.filter(c => !c.parent_id).map(main => {
              const subs = categories.filter(s => s.parent_id === main.id);
              const isMainSelected =
                selectedCategory.toLowerCase() === (main.slug || '').toLowerCase() ||
                selectedCategory.toLowerCase() === (main.name || '').toLowerCase();
              return (
                <React.Fragment key={main.id}>
                  <li>
                    <label className="filter-checkbox">
                      <input
                        type="radio"
                        name="category-filter"
                        value={main.slug || main.name}
                        checked={isMainSelected}
                        onChange={() => {
                          setSelectedCategory(main.slug || main.name);
                          onClose();
                        }}
                      />
                      <span style={{ fontWeight: 600 }}>{main.name}</span>
                      {main.product_count > 0 && <span className="count">({main.product_count})</span>}
                    </label>
                  </li>
                  {subs.map(sub => {
                    const isSubSelected =
                      selectedCategory.toLowerCase() === (sub.slug || '').toLowerCase() ||
                      selectedCategory.toLowerCase() === (sub.name || '').toLowerCase();
                    return (
                      <li key={sub.id} style={{ paddingLeft: '18px' }}>
                        <label className="filter-checkbox" style={{ fontSize: '13px' }}>
                          <input
                            type="radio"
                            name="category-filter"
                            value={sub.slug || sub.name}
                            checked={isSubSelected}
                            onChange={() => {
                              setSelectedCategory(sub.slug || sub.name);
                              onClose();
                            }}
                          />
                          <span style={{ color: 'var(--muted)' }}>↳ {sub.name}</span>
                          {sub.product_count > 0 && <span className="count">({sub.product_count})</span>}
                        </label>
                      </li>
                    );
                  })}
                </React.Fragment>
              );
            })
          )}
        </ul>
      </div>

      <div className="filter-group">
        <span className="filter-title">Price Range</span>
        <div className="price-chips">
          {[
            { value: 'all', label: 'All' },
            { value: 'under-100', label: 'Under ₹100' },
            { value: '100-500', label: '₹100 – ₹500' },
            { value: 'over-500', label: 'Over ₹500' }
          ].map(chip => (
            <button
              key={chip.value}
              type="button"
              className={`price-chip ${priceRange === chip.value ? 'is-active' : ''}`}
              onClick={() => {
                setPriceRange(chip.value);
                onClose();
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>
      </div>

      <div className="filter-group">
        <span className="filter-title">Availability</span>
        <ul className="filter-list">
          {[
            { value: 'all', label: 'All Items' },
            { value: 'bestseller', label: 'Bestsellers' },
            { value: 'new', label: 'New Arrivals' },
            { value: 'sale', label: 'On Sale' }
          ].map(item => (
            <li key={item.value}>
              <label className="filter-checkbox">
                <input
                  type="radio"
                  name="avail-filter"
                  value={item.value}
                  checked={availability === item.value}
                  onChange={() => {
                    setAvailability(item.value);
                    onClose();
                  }}
                />
                <span>{item.label}</span>
              </label>
            </li>
          ))}
        </ul>
      </div>

      {availableColors.length > 0 && (
        <div className="filter-group">
          <span className="filter-title">Colour Tone</span>
          <div className="color-swatches-filter">
            {availableColors.map(c => (
              <button
                key={c.name}
                type="button"
                className={`color-swatch-filter-btn ${selectedColor.toLowerCase() === c.name.toLowerCase() ? 'is-active' : ''}`}
                style={{ background: c.hex }}
                title={c.name}
                aria-label={c.name}
                onClick={() => setSelectedColor(selectedColor.toLowerCase() === c.name.toLowerCase() ? 'all' : c.name)}
              />
            ))}
          </div>
        </div>
      )}
    </SideDrawerShell>
  );
}

export default ShopFilterDrawer;
