'use client';

import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Modal } from './Modal';
import { Icon } from './Icons';
import { getAdminMediaLibrary, deleteAdminMedia, resolveAdminImageUrl } from '../lib/api';

function formatFileSize(bytes) {
  const num = Number(bytes) || 0;
  if (!num) return '';
  if (num < 1024) return `${num} B`;
  if (num < 1024 * 1024) return `${Math.round(num / 1024)} KB`;
  return `${(num / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Reusable modal listing all previously uploaded images across R2, local uploads, and DB records,
 * organized accurately by Product Category and respective Products.
 */
export function ExistingImageModal({
  isOpen,
  onClose,
  onSelect,
  selectedUrl = '',
  title = 'Select Existing Image'
}) {
  const [items, setItems] = useState([]);
  const [categories, setCategories] = useState([]);
  const [activeCategory, setActiveCategory] = useState('all');
  const [activeProduct, setActiveProduct] = useState('all');
  const [loading, setLoading] = useState(false);
  const [deletingUrl, setDeletingUrl] = useState('');
  const [previewItem, setPreviewItem] = useState(null);
  const [error, setError] = useState('');
  const categoryRowRef = useRef(null);
  const productRowRef = useRef(null);

  const scrollHorizontalRow = (ref, delta) => {
    if (!ref?.current) return;
    ref.current.scrollBy({ left: delta, behavior: 'smooth' });
  };

  const loadImages = async () => {
    setLoading(true);
    setError('');
    try {
      const data = await getAdminMediaLibrary({}, { bypassCache: true });
      const list = Array.isArray(data?.items) ? data.items : [];
      const catList = Array.isArray(data?.categories) && data.categories.length > 0
        ? data.categories
        : (Array.isArray(data?.folders) ? data.folders.map((f) => ({ name: f, count: list.filter((i) => (i.folder || 'general') === f).length })) : []);
      setItems(list);
      setCategories(catList);
    } catch (err) {
      setError(err?.message || 'Failed to load uploaded images');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setActiveCategory('all');
    setActiveProduct('all');
    loadImages();
  }, [isOpen]);

  // Filter items by selected category
  const categoryItems = useMemo(() => {
    if (activeCategory === 'all') return items;
    const target = activeCategory.toLowerCase();
    return items.filter((item) => {
      if (Array.isArray(item.category_names) && item.category_names.length > 0) {
        return item.category_names.some((c) => String(c).toLowerCase() === target);
      }
      return String(item.folder || '').toLowerCase() === target;
    });
  }, [items, activeCategory]);

  // Extract distinct products inside the currently selected category
  const categoryProducts = useMemo(() => {
    if (activeCategory === 'all') return [];
    const prodCounts = new Map();
    categoryItems.forEach((item) => {
      (item.product_names || []).forEach((pname) => {
        if (!pname) return;
        prodCounts.set(pname, (prodCounts.get(pname) || 0) + 1);
      });
    });
    return Array.from(prodCounts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [activeCategory, categoryItems]);

  // Final filtered items (by category + selected product within that category)
  const filteredItems = useMemo(() => {
    if (activeCategory === 'all' || activeProduct === 'all') return categoryItems;
    const targetProd = activeProduct.toLowerCase();
    return categoryItems.filter((item) =>
      (item.product_names || []).some((p) => String(p).toLowerCase() === targetProd)
    );
  }, [categoryItems, activeCategory, activeProduct]);

  const handleSelectCategory = (catName) => {
    setActiveCategory(catName);
    setActiveProduct('all');
  };

  const handlePick = (url) => {
    if (!url) return;
    onSelect?.(url);
    onClose?.();
  };

  const handleDeleteImage = async (e, item) => {
    e.stopPropagation();
    if (!item || deletingUrl) return;
    const confirmed = confirm(
      `Delete "${item.product_names?.[0] || item.filename}" permanently?\nThis will remove it from Cloudflare R2 and stored references.`
    );
    if (!confirmed) return;

    setDeletingUrl(item.url);
    setError('');
    try {
      await deleteAdminMedia({ url: item.url, key: item.key || '' });
      setItems((prev) => prev.filter((x) => x.url !== item.url));
      if (previewItem?.url === item.url) setPreviewItem(null);
    } catch (err) {
      setError(err?.message || 'Failed to delete image');
    } finally {
      setDeletingUrl('');
    }
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={() => {
          setPreviewItem(null);
          onClose?.();
        }}
        title={title}
        fullScreen={false}
        maxWidth="90vw"
        maxHeight="94vh"
        height="94vh"
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', height: '100%', minHeight: 0 }}>
          <style>{`.existing-img-scroll-row::-webkit-scrollbar { display: none; }`}</style>
          {/* Single-Row Category Filter Tabs with Left / Right Swipe Controls */}
          {categories.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px', flexShrink: 0 }}>
              <button
                type="button"
                onClick={() => scrollHorizontalRow(categoryRowRef, -240)}
                aria-label="Scroll categories left"
                title="Scroll left"
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '999px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Icon name="chevronLeft" size={16} />
              </button>

              <div
                ref={categoryRowRef}
                className="existing-img-scroll-row"
                style={{
                  display: 'flex',
                  gap: '6px',
                  flexWrap: 'nowrap',
                  alignItems: 'center',
                  overflowX: 'auto',
                  scrollBehavior: 'smooth',
                  scrollbarWidth: 'none',
                  msOverflowStyle: 'none',
                  flex: 1,
                  minWidth: 0,
                  padding: '2px 0'
                }}
              >
                <button
                  type="button"
                  onClick={() => handleSelectCategory('all')}
                  style={{
                    padding: '6px 13px',
                    borderRadius: '999px',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: activeCategory === 'all' ? '1.5px solid #065935' : '1px solid #cbd5e1',
                    background: activeCategory === 'all' ? '#065935' : '#ffffff',
                    color: activeCategory === 'all' ? '#ffffff' : '#334155'
                  }}
                >
                  All ({items.length})
                </button>
                {categories.map((cat) => {
                  const isSelected = activeCategory === cat.name;
                  return (
                    <button
                      key={cat.name}
                      type="button"
                      onClick={() => handleSelectCategory(cat.name)}
                      style={{
                        padding: '6px 13px',
                        borderRadius: '999px',
                        fontSize: '12px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        border: isSelected ? '1.5px solid #065935' : '1px solid #cbd5e1',
                        background: isSelected ? '#065935' : '#ffffff',
                        color: isSelected ? '#ffffff' : '#334155'
                      }}
                    >
                      {cat.name} ({cat.count})
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => scrollHorizontalRow(categoryRowRef, 240)}
                aria-label="Scroll categories right"
                title="Scroll right"
                style={{
                  width: '30px',
                  height: '30px',
                  borderRadius: '999px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Icon name="chevronRight" size={16} />
              </button>
            </div>
          )}

          {/* Single-Row Respective Products within Selected Category */}
          {activeCategory !== 'all' && categoryProducts.length > 0 && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '6px',
                padding: '6px 8px',
                background: '#f8fafc',
                borderRadius: '8px',
                border: '1px solid #e2e8f0',
                flexShrink: 0
              }}
            >
              <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#475569', whiteSpace: 'nowrap', flexShrink: 0 }}>
                Products:
              </span>
              <button
                type="button"
                onClick={() => scrollHorizontalRow(productRowRef, -220)}
                aria-label="Scroll products left"
                title="Scroll left"
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '999px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Icon name="chevronLeft" size={14} />
              </button>
              <div
                ref={productRowRef}
                className="existing-img-scroll-row"
                style={{
                  display: 'flex',
                  gap: '6px',
                  flexWrap: 'nowrap',
                  alignItems: 'center',
                  overflowX: 'auto',
                  scrollBehavior: 'smooth',
                  scrollbarWidth: 'none',
                  msOverflowStyle: 'none',
                  flex: 1,
                  minWidth: 0
                }}
              >
                <button
                  type="button"
                  onClick={() => setActiveProduct('all')}
                  style={{
                    padding: '4px 10px',
                    borderRadius: '999px',
                    fontSize: '11.5px',
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                    flexShrink: 0,
                    border: activeProduct === 'all' ? '1.5px solid #0f172a' : '1px solid #cbd5e1',
                    background: activeProduct === 'all' ? '#0f172a' : '#ffffff',
                    color: activeProduct === 'all' ? '#ffffff' : '#334155'
                  }}
                >
                  All in {activeCategory}
                </button>
                {categoryProducts.map((prod) => {
                  const isProdSelected = activeProduct === prod.name;
                  return (
                    <button
                      key={prod.name}
                      type="button"
                      onClick={() => setActiveProduct(prod.name)}
                      style={{
                        padding: '4px 10px',
                        borderRadius: '999px',
                        fontSize: '11.5px',
                        fontWeight: 600,
                        cursor: 'pointer',
                        whiteSpace: 'nowrap',
                        flexShrink: 0,
                        border: isProdSelected ? '1.5px solid #0f172a' : '1px solid #cbd5e1',
                        background: isProdSelected ? '#0f172a' : '#ffffff',
                        color: isProdSelected ? '#ffffff' : '#334155'
                      }}
                    >
                      {prod.name} ({prod.count})
                    </button>
                  );
                })}
              </div>
              <button
                type="button"
                onClick={() => scrollHorizontalRow(productRowRef, 220)}
                aria-label="Scroll products right"
                title="Scroll right"
                style={{
                  width: '24px',
                  height: '24px',
                  borderRadius: '999px',
                  border: '1px solid #cbd5e1',
                  background: '#ffffff',
                  color: '#334155',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  cursor: 'pointer',
                  flexShrink: 0
                }}
              >
                <Icon name="chevronRight" size={14} />
              </button>
            </div>
          )}

          {/* Content State */}
          {error && (
            <div style={{ padding: '12px 14px', background: '#fef2f2', border: '1px solid #fecaca', borderRadius: '8px', color: '#b91c1c', fontSize: '13px', fontWeight: 600, flexShrink: 0 }}>
              {error}
            </div>
          )}

          {loading && items.length === 0 ? (
            <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748b', fontSize: '13.5px' }}>
              Loading uploaded images...
            </div>
          ) : filteredItems.length === 0 ? (
            <div style={{ padding: '48px 16px', textAlign: 'center', color: '#64748b', fontSize: '13.5px', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
              No uploaded images found in this category.
            </div>
          ) : (
            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(auto-fill, minmax(150px, 1fr))',
                gap: '10px',
                flex: 1,
                minHeight: 0,
                overflowY: 'auto',
                paddingRight: '4px',
                alignContent: 'start'
              }}
            >
              {filteredItems.map((item) => {
                const isCurrent = Boolean(selectedUrl && selectedUrl === item.url);
                const isDeleting = deletingUrl === item.url;
                const displaySrc = resolveAdminImageUrl(item.url);
                const primaryTitle = item.product_names?.[0] || item.filename;
                const extraProdCount = (item.product_names?.length || 0) > 1 ? ` +${item.product_names.length - 1}` : '';
                const categoryLabel = item.category_names?.[0] || item.folder;
                return (
                  <div
                    key={item.url}
                    role="button"
                    tabIndex={0}
                    onClick={() => !isDeleting && handlePick(item.url)}
                    onKeyDown={(e) => {
                      if (!isDeleting && (e.key === 'Enter' || e.key === ' ')) {
                        e.preventDefault();
                        handlePick(item.url);
                      }
                    }}
                    title={`${primaryTitle} · ${categoryLabel}`}
                    style={{
                      display: 'flex',
                      flexDirection: 'column',
                      padding: '6px',
                      borderRadius: '10px',
                      background: isCurrent ? '#ecfdf5' : '#ffffff',
                      border: isCurrent ? '2px solid #059669' : '1px solid #e2e8f0',
                      cursor: isDeleting ? 'wait' : 'pointer',
                      textAlign: 'left',
                      opacity: isDeleting ? 0.6 : 1,
                      transition: 'border-color 0.15s ease, transform 0.12s ease'
                    }}
                  >
                    <div
                      style={{
                        position: 'relative',
                        width: '100%',
                        aspectRatio: '1 / 1',
                        borderRadius: '6px',
                        overflow: 'hidden',
                        background: '#f1f5f9',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginBottom: '6px'
                      }}
                    >
                      <img
                        src={displaySrc}
                        alt={primaryTitle}
                        loading="lazy"
                        style={{ width: '100%', height: '100%', objectFit: 'cover', display: 'block' }}
                        onError={(e) => {
                          e.currentTarget.style.opacity = '0.25';
                        }}
                      />
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPreviewItem(item);
                        }}
                        title="Preview image"
                        aria-label={`Preview ${primaryTitle}`}
                        style={{
                          position: 'absolute',
                          top: '6px',
                          right: '6px',
                          width: '28px',
                          height: '28px',
                          borderRadius: '999px',
                          border: '1px solid rgba(255,255,255,0.45)',
                          background: 'rgba(15, 23, 42, 0.72)',
                          color: '#ffffff',
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'center',
                          cursor: 'pointer',
                          padding: 0
                        }}
                      >
                        <Icon name="eye" size={14} />
                      </button>
                    </div>
                    <div
                      style={{
                        fontSize: '11.5px',
                        fontWeight: 700,
                        color: '#0f172a',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                        width: '100%'
                      }}
                    >
                      {primaryTitle}{extraProdCount}
                    </div>
                    <div
                      style={{
                        fontSize: '10px',
                        color: '#64748b',
                        display: 'flex',
                        justifyContent: 'space-between',
                        gap: '4px',
                        marginTop: '2px',
                        width: '100%'
                      }}
                    >
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{categoryLabel}</span>
                      {item.size ? <span style={{ flexShrink: 0 }}>{formatFileSize(item.size)}</span> : null}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => handleDeleteImage(e, item)}
                      disabled={Boolean(deletingUrl)}
                      style={{
                        marginTop: '6px',
                        width: '100%',
                        padding: '4px 6px',
                        borderRadius: '6px',
                        border: '1px solid #fecaca',
                        background: '#fef2f2',
                        color: '#dc2626',
                        fontSize: '11px',
                        fontWeight: 600,
                        cursor: deletingUrl ? 'not-allowed' : 'pointer'
                      }}
                    >
                      {isDeleting ? 'Deleting...' : 'Delete'}
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Modal>

      {/* Nested Eye-Icon Image Preview Popup */}
      <Modal
        isOpen={Boolean(previewItem)}
        onClose={() => setPreviewItem(null)}
        title={previewItem?.product_names?.[0] || previewItem?.filename || 'Image Preview'}
        fullScreen={false}
        maxWidth="600px"
      >
        {previewItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            <div
              style={{
                width: '100%',
                maxHeight: '68vh',
                borderRadius: '10px',
                overflow: 'hidden',
                background: '#f8fafc',
                border: '1px solid #e2e8f0',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center'
              }}
            >
              <img
                src={resolveAdminImageUrl(previewItem.url)}
                alt={previewItem.product_names?.[0] || previewItem.filename}
                style={{ width: '100%', maxHeight: '68vh', objectFit: 'contain', display: 'block' }}
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <div style={{ fontSize: '12px', color: '#64748b', fontWeight: 600 }}>
                {(previewItem.category_names?.length ? previewItem.category_names.join(', ') : previewItem.folder)}
                {previewItem.size ? ` · ${formatFileSize(previewItem.size)}` : ''}
              </div>
              <div style={{ display: 'flex', gap: '8px' }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => setPreviewItem(null)}
                >
                  Close
                </button>
                <button
                  type="button"
                  className="admin-btn admin-btn-primary"
                  onClick={() => {
                    const chosen = previewItem.url;
                    setPreviewItem(null);
                    handlePick(chosen);
                  }}
                >
                  Select This Image
                </button>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

export default ExistingImageModal;
