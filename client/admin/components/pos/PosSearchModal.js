'use client';

import React from 'react';

export function PosSearchModal({
  searchModalInputRef,
  searchModalQuery,
  setSearchModalQuery,
  searchModalHighlighted,
  setSearchModalHighlighted,
  searchModalMatches,
  itemSellingPriceFor,
  getEffectiveProductStock,
  onPickSearchModalItem,
  onClose
}) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.75)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100001,
        padding: '20px'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          width: '100%',
          maxWidth: '720px',
          maxHeight: '82%',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 20px 50px rgba(0,0,0,0.3)'
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', padding: '16px 20px', borderBottom: '1px solid #e2e8f0', background: '#0f172a' }}>
          <div style={{ fontSize: '15px', fontWeight: 900, color: '#ffffff', letterSpacing: '0.04em' }}>
            QUICK PRODUCT SEARCH [F2]
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'none', border: '1px solid #64748b', borderRadius: '5px', color: '#e2e8f0', fontWeight: 800, cursor: 'pointer', fontSize: '11px', padding: '5px 10px' }}
          >
            CLOSE [ESC]
          </button>
        </div>

        <div style={{ padding: '14px 20px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc' }}>
          <input
            ref={searchModalInputRef}
            type="text"
            value={searchModalQuery}
            onChange={(e) => {
              setSearchModalQuery(e.target.value);
              setSearchModalHighlighted(0);
            }}
            onKeyDown={(e) => {
              if (e.key === 'ArrowDown') {
                e.preventDefault();
                setSearchModalHighlighted(prev => Math.min(prev + 1, Math.max(searchModalMatches.length - 1, 0)));
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                setSearchModalHighlighted(prev => Math.max(prev - 1, 0));
              } else if (e.key === 'Enter') {
                e.preventDefault();
                const pick = searchModalMatches[searchModalHighlighted];
                if (pick) onPickSearchModalItem(pick);
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onClose();
              }
            }}
            placeholder="Type product name, SKU or scan Barcode / QR Code..."
            style={{
              width: '100%',
              padding: '10px 12px',
              borderRadius: '7px',
              border: '1.5px solid #065935',
              fontSize: '14px',
              fontWeight: 600,
              color: '#0f172a',
              outline: 'none'
            }}
          />
        </div>

        <div style={{ flex: 1, overflowY: 'auto', background: '#ffffff' }}>
          {searchModalMatches.length === 0 ? (
            <div style={{ padding: '28px 20px', textAlign: 'center', fontSize: '13px', color: '#94a3b8', fontStyle: 'italic' }}>
              No products found. Try another name, SKU or barcode.
            </div>
          ) : (
            searchModalMatches.map((match, sIdx) => {
              const p = match.product;
              const v = match.matchedVariant;
              const pVariants = Array.isArray(p.variants) ? p.variants : [];
              const isSingleVariant = pVariants.length <= 1;
              const displayPrice = isSingleVariant && (p.sale_price || p.price)
                ? (Number(p.sale_price) > 0 ? p.sale_price : p.price)
                : itemSellingPriceFor(v, p);
              const displayStock = getEffectiveProductStock(p, v || (isSingleVariant ? pVariants[0] : null));
              const bc = isSingleVariant
                ? (p.barcode || v?.barcode || `NP-${p.id}`)
                : (v?.barcode || p.barcode || `NP-${p.id}`);
              return (
                <div
                  key={`f2-${p.id}-${v?.id || 'main'}-${sIdx}`}
                  onClick={() => onPickSearchModalItem(match)}
                  onMouseEnter={() => setSearchModalHighlighted(sIdx)}
                  style={{
                    padding: '10px 20px',
                    borderBottom: '1px solid #f1f5f9',
                    cursor: 'pointer',
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: '14px',
                    background: sIdx === searchModalHighlighted ? '#ecfdf5' : '#ffffff'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>
                      {p.name} {(!isSingleVariant && v) ? `— ${v.model_name || v.color_name || ''} ${v.size_name || ''}` : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                      <span style={{ fontWeight: 800, color: '#065935' }}>{bc}</span>
                      {' · '}Stock {displayStock}
                      {p.category_name ? ` · ${p.category_name}` : ''}
                    </div>
                  </div>
                  <div style={{ fontWeight: 900, fontSize: '14px', color: '#0f172a', whiteSpace: 'nowrap' }}>
                    ₹{Number(displayPrice || 0).toLocaleString('en-IN')}
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div style={{ padding: '10px 20px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '11.5px', color: '#64748b', fontWeight: 600 }}>
            ↑ ↓ Navigate · Enter Add · Esc Close
          </span>
          <span style={{ fontSize: '11.5px', color: '#065935', fontWeight: 800 }}>
            {searchModalMatches.length} result(s)
          </span>
        </div>
      </div>
    </div>
  );
}

export default PosSearchModal;
