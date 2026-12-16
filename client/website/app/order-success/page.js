'use client';

import React, { Suspense, useState, useEffect } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Icon } from '../../components/common/Icons';
import { getOrderDetails } from '../../lib/api';

function OrderSuccessContent({ initialOutcome = 'confirmed' }) {
  const searchParams = useSearchParams();
  const orderNumber = searchParams.get('order') || 'NP-ORD-CONFIRMED';
  const statusParam = (searchParams.get('status') || '').toLowerCase();
  const reasonParam = searchParams.get('reason') || '';

  const [order, setOrder] = useState(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!orderNumber || orderNumber === 'NP-ORD-CONFIRMED') {
      setLoading(false);
      return;
    }

    getOrderDetails(orderNumber)
      .then(data => {
        if (data) setOrder(data);
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [orderNumber]);

  const outcome = statusParam === 'cancelled'
    ? 'cancelled'
    : statusParam === 'failed'
      ? 'failed'
      : order?.payment_status === 'failed'
        ? 'failed'
        : order?.order_status === 'cancelled'
          ? 'cancelled'
          : initialOutcome === 'failed'
            ? 'failed'
            : 'confirmed';

  const isFailed = outcome === 'failed';
  const isCancelled = outcome === 'cancelled';
  const isNegativeOutcome = isFailed || isCancelled;
  const accentColor = isFailed ? '#c8102e' : isCancelled ? '#b45309' : '#065935';
  const badgeBg = isFailed ? '#fdeced' : isCancelled ? '#fef8eb' : '#edf7f0';
  const badgeBorder = isFailed ? '#fad2d6' : isCancelled ? '#fde68a' : '#c9ebd4';

  const headingText = isFailed
    ? 'Payment Failed'
    : isCancelled
      ? 'Order Cancelled'
      : 'Thank You for Your Order!';

  const subText = isFailed
    ? (reasonParam || 'We could not complete your payment transaction. Your cart is still saved so you can try again.')
    : isCancelled
      ? (reasonParam || 'Your payment was cancelled before completion. Any reserved stock has been released and your cart items remain saved.')
      : 'Your order has been placed successfully and is being prepared with thoughtful care.';

  const statusBadgeText = isFailed
    ? 'Payment Failed'
    : isCancelled
      ? 'Cancelled'
      : (order?.order_status || 'Order Confirmed');

  return (
    <div className="order-success-page" style={{ padding: '60px 20px', background: 'var(--surface)' }}>
      <div className="container" style={{ maxWidth: '680px', margin: '0 auto' }}>
        {/* Header Status Card */}
        <div style={{ textAlign: 'center', marginBottom: '32px' }}>
          <div style={{
            width: '68px',
            height: '68px',
            borderRadius: '50%',
            background: isFailed ? 'rgba(200, 16, 46, 0.1)' : isCancelled ? 'rgba(180, 83, 9, 0.12)' : 'rgba(6, 89, 53, 0.1)',
            color: accentColor,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            margin: '0 auto 20px',
            fontSize: '28px',
            fontWeight: 700
          }}>
            {isFailed ? '✕' : isCancelled ? '!' : <Icon name="check" size={32} />}
          </div>

          <h1 data-testid="order-outcome-heading" style={{ fontSize: '30px', fontWeight: 700, marginBottom: '8px', color: 'var(--ink)' }}>
            {headingText}
          </h1>
          <p style={{ color: 'var(--muted)', fontSize: '15px', lineHeight: 1.6, maxWidth: '500px', margin: '0 auto' }}>
            {subText}
          </p>
        </div>

        {/* Reference Banner */}
        <div style={{
          background: '#ffffff',
          padding: '20px 24px',
          borderRadius: '12px',
          border: '1px solid #ebe6df',
          boxShadow: '0 2px 10px rgba(0,0,0,0.02)',
          marginBottom: '24px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: '12px'
        }}>
          <div>
            <div style={{ fontSize: '12px', color: 'var(--muted)', textTransform: 'uppercase', letterSpacing: '0.05em', fontWeight: 600 }}>
              Order Reference
            </div>
            <div data-testid="order-reference-number" style={{ fontSize: '18px', fontWeight: 700, color: 'var(--ink)', marginTop: '2px' }}>
              {order?.order_number || orderNumber}
            </div>
          </div>
          <span
            data-testid="order-status-badge"
            style={{
              fontSize: '12px',
              fontWeight: 700,
              textTransform: 'uppercase',
              letterSpacing: '0.06em',
              padding: '5px 12px',
              borderRadius: '16px',
              background: badgeBg,
              color: accentColor,
              border: `1px solid ${badgeBorder}`
            }}
          >
            {statusBadgeText}
          </span>
        </div>

        {/* Ordered Items with Product Primary Images */}
        <div style={{
          background: '#ffffff',
          borderRadius: '14px',
          border: '1px solid #ebe6df',
          boxShadow: '0 2px 12px rgba(0,0,0,0.03)',
          overflow: 'hidden',
          marginBottom: '28px'
        }}>
          <div style={{
            padding: '16px 24px',
            background: '#faf8f5',
            borderBottom: '1px solid #ebe6df',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center'
          }}>
            <h3 style={{ fontSize: '15px', fontWeight: 700, margin: 0, color: 'var(--ink)' }}>
              Ordered Items {order?.items?.length ? `(${order.items.length})` : ''}
            </h3>
            <span style={{ fontSize: '12px', color: 'var(--muted)' }}>
              {order?.payment_method ? `Method: ${order.payment_method.toUpperCase()}` : ''}
            </span>
          </div>

          <div style={{ padding: '20px 24px' }}>
            {loading ? (
              <div style={{ padding: '30px', textAlign: 'center', color: 'var(--muted)', fontSize: '14px' }}>
                Loading ordered products...
              </div>
            ) : order?.items && order.items.length > 0 ? (
              <div style={{ display: 'grid', gap: '16px' }}>
                {order.items.map((item, idx) => (
                  <div
                    key={idx}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '16px',
                      paddingBottom: idx !== order.items.length - 1 ? '16px' : '0',
                      borderBottom: idx !== order.items.length - 1 ? '1px dashed #eee' : 'none'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '16px' }}>
                      <img
                        src={item.image_url || item.image || '/assets/brand-logo.png'}
                        alt={item.product_name}
                        onError={(e) => { e.currentTarget.src = '/assets/brand-logo.png'; }}
                        style={{
                          width: '64px',
                          height: '76px',
                          objectFit: 'cover',
                          borderRadius: '8px',
                          border: '1px solid #ebe6df',
                          background: '#f8f8f8',
                          flexShrink: 0
                        }}
                      />
                      <div>
                        <div style={{ fontSize: '14px', fontWeight: 700, color: 'var(--ink)', marginBottom: '4px' }}>
                          {item.product_name}
                        </div>
                        {item.variant_info && (
                          <div style={{ fontSize: '12px', color: 'var(--muted)', marginBottom: '4px' }}>
                            {item.variant_info}
                          </div>
                        )}
                        <div style={{ fontSize: '12.5px', color: '#666' }}>
                          Qty: <strong>{item.quantity}</strong> × ₹{parseFloat(item.price).toFixed(2)}
                        </div>
                      </div>
                    </div>
                    <strong style={{ fontSize: '15px', color: 'var(--ink)', whiteSpace: 'nowrap' }}>
                      ₹{parseFloat(item.total).toFixed(2)}
                    </strong>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ textAlign: 'center', padding: '16px', color: 'var(--muted)', fontSize: '13.5px' }}>
                Confirmation details and digital dispatch receipt have been processed.
              </div>
            )}

            {/* Bill Summary */}
            {order && (
              <div style={{
                marginTop: '20px',
                paddingTop: '16px',
                borderTop: '1px solid #ebe6df',
                display: 'grid',
                gap: '8px',
                fontSize: '13.5px'
              }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#666' }}>
                  <span>Subtotal</span>
                  <span>₹{parseFloat(order.subtotal || 0).toFixed(2)}</span>
                </div>
                {parseFloat(order.discount || 0) > 0 && (
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#065935' }}>
                    <span>Coupon Discount</span>
                    <span>−₹{parseFloat(order.discount).toFixed(2)}</span>
                  </div>
                )}
                <div style={{ display: 'flex', justifyContent: 'space-between', color: '#666' }}>
                  <span>Shipping Fee</span>
                  <span>
                    {parseFloat(order.shipping_fee || 0) === 0 ? (
                      <span style={{ color: '#065935', fontWeight: 600 }}>FREE</span>
                    ) : (
                      `₹${parseFloat(order.shipping_fee).toFixed(2)}`
                    )}
                  </span>
                </div>
                <div style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontWeight: 700,
                  fontSize: '16px',
                  color: 'var(--ink)',
                  paddingTop: '8px',
                  borderTop: '1px solid #eee'
                }}>
                  <span>Total Paid / Payable</span>
                      <span style={{ color: accentColor }}>
                        ₹{parseFloat(order.total_amount || 0).toFixed(2)}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

        {/* Action Buttons */}
        <div style={{ display: 'flex', gap: '14px', justifyContent: 'center', flexWrap: 'wrap' }}>
          {isNegativeOutcome ? (
            <>
              <Link href="/checkout" className="btn" style={{ background: accentColor, color: '#fff' }}>
                Retry Checkout ↺
              </Link>
              <Link href="/account" className="btn btn--outline">
                View My Orders
              </Link>
              <Link href="/shop" className="btn btn--outline">
                Return to Shop
              </Link>
            </>
          ) : (
            <>
              <Link href="/shop" className="btn" style={{ background: '#065935', color: '#fff' }}>
                Continue Shopping →
              </Link>
              <Link href="/account" className="btn btn--outline">
                View My Orders
              </Link>
            </>
          )}
        </div>
      </div>
    </div>
  );
}

export default function OrderSuccessPage({ initialOutcome = 'confirmed' }) {
  return (
    <Suspense fallback={<div className="container" style={{ padding: '80px 20px', textAlign: 'center' }}>Loading receipt...</div>}>
      <OrderSuccessContent initialOutcome={initialOutcome} />
    </Suspense>
  );
}
