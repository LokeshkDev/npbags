'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { SmartImage } from '../common/SmartImage';

function MobileNavSubMenu({ items, onNavigate, level = 0 }) {
  const [openIndex, setOpenIndex] = useState(null);

  return (
    <ul
      style={{
        listStyle: 'none',
        padding: level === 0 ? '6px 12px 10px 24px' : '4px 0 4px 16px',
        margin: level === 0 ? '4px 0 8px' : '2px 0',
        background: level === 0 ? '#f8fafc' : 'transparent',
        borderRadius: '8px',
        borderLeft: level === 0
          ? '3px solid var(--np-green, #065935)'
          : '2px solid #e2e8f0'
      }}
    >
      {items.map((sub, idx) => {
        const children = Array.isArray(sub.sub_items)
          ? sub.sub_items.filter(child => child && child.label)
          : [];
        const hasChildren = children.length > 0;
        const isOpen = openIndex === idx;

        return (
          <li key={idx} style={{ padding: '6px 0' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
              <Link
                href={sub.url || '#'}
                onClick={onNavigate}
                style={{
                  flexGrow: 1,
                  fontSize: '13px',
                  color: '#4b5563',
                  textDecoration: 'none',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between'
                }}
              >
                <span>{sub.label}</span>
              </Link>
              {hasChildren ? (
                <button
                  type="button"
                  aria-label={`Toggle ${sub.label} submenu`}
                  onClick={() => setOpenIndex(isOpen ? null : idx)}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: '4px 8px',
                    cursor: 'pointer',
                    color: '#6b7280',
                    fontSize: '11px'
                  }}
                >
                  {isOpen ? '▲' : '▼'}
                </button>
              ) : (
                <span style={{ fontSize: '11px', color: '#94a3b8' }}>&rarr;</span>
              )}
            </div>
            {hasChildren && isOpen && (
              <MobileNavSubMenu items={children} onNavigate={onNavigate} level={level + 1} />
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function MobileNavDrawer({
  isOpen,
  onClose,
  brandLogoUrl,
  primaryNavItems,
  activeNavIndex,
  expandedMobileItem,
  setExpandedMobileItem,
  onSelectNav
}) {
  const [entered, setEntered] = useState(false);

  useEffect(() => {
    if (!isOpen) {
      setEntered(false);
      return;
    }
    const id = requestAnimationFrame(() => setEntered(true));
    return () => cancelAnimationFrame(id);
  }, [isOpen]);

  const visualOpen = isOpen && entered;

  return (
    <>
      <div
        className={`mobile-side-backdrop ${visualOpen ? 'is-open' : ''}`}
        onClick={onClose}
      />
      <div className={`mobile-side-drawer ${visualOpen ? 'is-open' : ''}`} aria-hidden={!isOpen}>
        <div className="mobile-drawer-header">
          <Link href="/" className="mobile-drawer-brand" onClick={onClose}>
            <SmartImage src={brandLogoUrl} alt="NP GRAND SHOPPING" width={100} height={38} sizes="100px" className="brand-logo-img" style={{ height: '38px' }} />
            <span className="brand-title-wrap">
              <span className="brand-title-grand">GRAND</span>
              <span className="brand-title-shopping">SHOPPING</span>
            </span>
          </Link>
          <button
            type="button"
            className="mobile-drawer-close"
            aria-label="Close menu"
            onClick={onClose}
          >
            ✕
          </button>
        </div>

        <nav className="mobile-drawer-nav">
          <ul className="mobile-drawer-list">
            {primaryNavItems.map((item, idx) => {
              const isActive = activeNavIndex === idx;
              const hasSub = Array.isArray(item.sub_items) && item.sub_items.length > 0;
              const isExpanded = expandedMobileItem === idx;

              return (
                <li key={idx} className="mobile-drawer-item" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                  <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', width: '100%' }}>
                    <Link
                      href={item.url}
                      className={`mobile-drawer-link ${isActive ? 'is-active' : ''}`}
                      onClick={() => onSelectNav(idx)}
                      style={{ flexGrow: 1 }}
                    >
                      <span>{item.label}</span>
                    </Link>
                    {hasSub ? (
                      <button
                        type="button"
                        aria-label={`Toggle ${item.label} submenu`}
                        onClick={(e) => {
                          e.stopPropagation();
                          setExpandedMobileItem(isExpanded ? null : idx);
                        }}
                        style={{
                          background: 'none',
                          border: 'none',
                          padding: '12px 16px',
                          cursor: 'pointer',
                          color: '#6b7280',
                          fontSize: '13px',
                          display: 'flex',
                          alignItems: 'center'
                        }}
                      >
                        {isExpanded ? '▲' : '▼'}
                      </button>
                    ) : (
                      <span className="mobile-drawer-arrow" aria-hidden="true">&rarr;</span>
                    )}
                  </div>

                  {hasSub && isExpanded && (
                    <MobileNavSubMenu
                      items={item.sub_items}
                      onNavigate={() => onSelectNav(idx)}
                    />
                  )}
                </li>
              );
            })}
          </ul>
        </nav>

        <div className="mobile-drawer-footer">
          <Link href="/account" className="mobile-drawer-action-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
              <circle cx="12" cy="7" r="4" />
            </svg>
            <span>My Account</span>
          </Link>
          <Link href="/wishlist" className="mobile-drawer-action-btn" onClick={onClose}>
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8">
              <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
            </svg>
            <span>Wishlist</span>
          </Link>
        </div>
      </div>
    </>
  );
}

export default MobileNavDrawer;
