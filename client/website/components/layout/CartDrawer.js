'use client';

import React, { useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Icon } from '../common/Icons';
import { useCart } from '../../lib/cart-context';
import { SmartImage } from '../common/SmartImage';
import { useAuth } from '../../lib/auth-context';

export function CartDrawer() {
  const router = useRouter();
  const { user } = useAuth();
  const {
    cart,
    count,
    subtotal,
    freeShippingThreshold,
    standardShippingFee,
    remainingForFreeShipping,
    freeShippingProgress,
    refreshDeliverySettings,
    isOpen,
    closeCart,
    updateQty,
    removeFromCart
  } = useCart();

  useEffect(() => {
    if (isOpen) {
      refreshDeliverySettings();
      document.body.classList.add('drawer-open');
      const handleKeyDown = (e) => {
        if (e.key === 'Escape') closeCart();
      };
      window.addEventListener('keydown', handleKeyDown);
      return () => {
        document.body.classList.remove('drawer-open');
        window.removeEventListener('keydown', handleKeyDown);
      };
    } else {
      document.body.classList.remove('drawer-open');
    }
  }, [isOpen, closeCart, refreshDeliverySettings]);

  const handleCheckout = () => {
    closeCart();
    if (!user) {
      router.push('/account?redirect=/checkout');
    } else {
      router.push('/checkout');
    }
  };

  return (
    <>
      <div
        className={`cart-overlay ${isOpen ? 'is-open' : ''}`}
        onClick={closeCart}
        aria-hidden={!isOpen}
        data-cart-close
      />
      <aside
        className={`cart-panel ${isOpen ? 'is-open' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label="Shopping bag"
      >
        <div className="cart-head">
          <h2>Your bag <span data-drawer-count>({count})</span></h2>
          <button
            type="button"
            className="icon-button"
            onClick={closeCart}
            aria-label="Close shopping bag"
            data-cart-close
          >
            <Icon name="close" size={20} />
          </button>
        </div>

        <div className="cart-items" data-cart-items>
          {(!cart || cart.length === 0) ? (
            <div className="cart-empty">Your bag is waiting for something lovely.</div>
          ) : (
            cart.map((item, i) => (
              <div className="cart-line" key={`${item.id}-${item.variant_id || item.model_name || ''}-${item.size}-${item.color}-${i}`}>
                <SmartImage
                  src={item.image || '/assets/brand-logo.png'}
                  alt={item.name}
                  width={68}
                  height={82}
                  sizes="80px"
                  quality={72}
                  style={{ width: '68px', height: '82px', objectFit: 'cover', borderRadius: '8px', border: '1px solid #ebe6df', background: '#f8f8f8', flexShrink: 0 }}
                />
                <div>
                  <strong>{item.name}</strong>
                  <small>
                    ₹{item.price.toFixed(2)}{' '}
                    {(item.variant_info || item.model_name)
                      ? `· ${item.variant_info || item.model_name}`
                      : (item.size ? `· ${item.size}` : '')}
                  </small>
                  <div className="cart-line-actions">
                    <button
                      type="button"
                      onClick={() => updateQty(i, item.qty - 1)}
                      aria-label={`Decrease quantity for ${item.name}`}
                      data-qty-minus={i}
                    >
                      −
                    </button>
                    <span style={{ fontSize: '12px', fontWeight: 700 }}>{item.qty}</span>
                    <button
                      type="button"
                      onClick={() => updateQty(i, item.qty + 1)}
                      aria-label={`Increase quantity for ${item.name}`}
                      data-qty-plus={i}
                    >
                      +
                    </button>
                  </div>
                </div>
                <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', justifyContent: 'space-between' }}>
                  <button
                    type="button"
                    className="cart-remove-item-btn"
                    onClick={() => removeFromCart(i)}
                    aria-label={`Remove ${item.name} from bag`}
                    title="Remove item"
                    style={{
                      background: 'none',
                      border: 'none',
                      color: '#9ca3af',
                      cursor: 'pointer',
                      padding: '4px',
                      borderRadius: '6px',
                      display: 'inline-flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      transition: 'all 0.2s ease'
                    }}
                    onMouseOver={(e) => { e.currentTarget.style.color = '#c8102e'; e.currentTarget.style.backgroundColor = 'rgba(200, 16, 46, 0.08)'; }}
                    onMouseOut={(e) => { e.currentTarget.style.color = '#9ca3af'; e.currentTarget.style.backgroundColor = 'transparent'; }}
                  >
                    <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M3 6h18M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                      <line x1="10" y1="11" x2="10" y2="17" />
                      <line x1="14" y1="11" x2="14" y2="17" />
                    </svg>
                  </button>
                  <strong style={{ fontSize: '13.5px', marginTop: '10px', color: 'var(--ink)' }}>₹{(item.price * item.qty).toFixed(2)}</strong>
                </div>
              </div>
            ))
          )}
        </div>

        <div className="cart-foot">
          {subtotal > 0 && (
            <div style={{ marginBottom: '12px', padding: '10px 12px', background: '#f8faf8', border: '1px solid #e2ece5', borderRadius: '8px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px', fontWeight: 600, color: '#065935', marginBottom: '6px' }}>
                <span>
                  {remainingForFreeShipping <= 0
                    ? '✓ Free standard shipping unlocked!'
                    : `Add ₹${remainingForFreeShipping.toFixed(0)} more for FREE shipping`}
                </span>
                {remainingForFreeShipping > 0 && (
                  <span style={{ color: '#475569', fontSize: '11.5px' }}>Fee: ₹{standardShippingFee}</span>
                )}
              </div>
              <div style={{ height: '5px', width: '100%', background: '#e2e8f0', borderRadius: '999px', overflow: 'hidden' }}>
                <div style={{ height: '100%', width: `${freeShippingProgress}%`, background: '#065935', transition: 'width 0.3s ease' }} />
              </div>
            </div>
          )}
          <div className="cart-total">
            <span>Subtotal</span>
            <span data-cart-total>₹{subtotal.toFixed(2)}</span>
          </div>
          {subtotal > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12.5px', color: 'var(--muted)', margin: '-6px 0 12px' }}>
              <span>Standard Shipping</span>
              <strong style={{ color: remainingForFreeShipping <= 0 ? '#065935' : 'var(--ink)' }}>
                {remainingForFreeShipping <= 0 ? 'FREE' : `₹${Number(standardShippingFee || 0).toFixed(2)}`}
              </strong>
            </div>
          )}
          <button
            type="button"
            className="btn"
            style={{ width: '100%' }}
            onClick={handleCheckout}
            data-checkout
          >
            Continue to checkout →
          </button>
          <p style={{ fontSize: '11px', textAlign: 'center', marginTop: '12px', color: 'var(--muted)' }}>
            {freeShippingThreshold <= 0
              ? 'Free shipping on all orders.'
              : `Free shipping on orders over ₹${freeShippingThreshold} · Standard shipping: ₹${standardShippingFee}`}
          </p>
        </div>
      </aside>
    </>
  );
}
