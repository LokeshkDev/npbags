'use client';

import React from 'react';
import Link from 'next/link';
import { Modal } from './Modal';
import { resolveAdminImageUrl } from '../lib/api';

function formatBillDateTime(value) {
  if (!value) return '—';
  try {
    return new Date(value).toLocaleString('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch (_) {
    return String(value);
  }
}

export function BillPreviewModal({
  bill,
  loading = false,
  onClose,
  onEditPOS,
  onPreviewImage
}) {
  if (!bill) return null;

  const isPOS = String(bill.order_type || '').toLowerCase() === 'pos';
  const items = Array.isArray(bill.items) ? bill.items : [];
  const totalAmount = Number(bill.total_amount || 0);
  const discountAmount = Number(bill.discount_amount ?? bill.discount ?? 0);
  const subtotalAmount = Number(bill.subtotal || (totalAmount + discountAmount));
  const cgst = Number(bill.cgst_amount || 0);
  const sgst = Number(bill.sgst_amount || 0);
  const igst = Number(bill.igst_amount || 0);
  const shipping = Number(bill.shipping_charge ?? bill.shipping_fee ?? 0);

  const cleanPhoneDigits = String(bill.customer_phone || '').replace(/\D/g, '');
  const waPhone = cleanPhoneDigits.length === 10 ? `91${cleanPhoneDigits}` : cleanPhoneDigits;

  let shippingAddrText = '';
  if (bill.shipping_address && typeof bill.shipping_address === 'object') {
    const a = bill.shipping_address;
    shippingAddrText = [a.address || a.street, a.city, a.state, a.pincode || a.zip].filter(Boolean).join(', ');
  } else if (typeof bill.shipping_address === 'string') {
    shippingAddrText = bill.shipping_address;
  }

  return (
    <Modal
      isOpen={Boolean(bill)}
      onClose={onClose}
      title={`${isPOS ? 'POS Bill' : 'Order'} Details: ${bill.order_number || ''}`}
      maxWidth="660px"
    >
      <div style={{ display: 'flex', flexDirection: 'column', gap: '14px' }}>
        {/* Header Summary */}
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: '12px',
            flexWrap: 'wrap',
            paddingBottom: '12px',
            borderBottom: '1px solid #e2e8f0'
          }}
        >
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <span
                style={{
                  background: isPOS ? '#ecfdf5' : '#e0e7ff',
                  color: isPOS ? '#065935' : '#3730a3',
                  padding: '3px 9px',
                  borderRadius: '6px',
                  fontSize: '11px',
                  fontWeight: 800
                }}
              >
                {isPOS ? 'WALK-IN POS' : 'ONLINE ORDER'}
              </span>
              {bill.branch_name && (
                <span
                  style={{
                    background: '#f8fafc',
                    color: '#334155',
                    border: '1px solid #cbd5e1',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700
                  }}
                >
                  {bill.branch_name}
                </span>
              )}
              {bill.order_status && (
                <span
                  style={{
                    background: '#f1f5f9',
                    color: '#0f172a',
                    padding: '2px 8px',
                    borderRadius: '6px',
                    fontSize: '11px',
                    fontWeight: 700,
                    textTransform: 'uppercase'
                  }}
                >
                  {bill.order_status}
                </span>
              )}
            </div>
            <div style={{ fontSize: '12px', color: '#64748b', marginTop: '6px', fontWeight: 600 }}>
              Time (IST): <strong style={{ color: '#0f172a' }}>{formatBillDateTime(bill.created_at)}</strong>
            </div>
          </div>

          <div style={{ textAlign: 'right' }}>
            <div style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>NET TOTAL</div>
            <div style={{ fontSize: '20px', fontWeight: 900, color: '#065935' }}>
              ₹{totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
            </div>
            <div style={{ fontSize: '11px', color: '#475569', fontWeight: 700, textTransform: 'uppercase' }}>
              {bill.payment_method || 'Cash'} {bill.payment_status ? `· ${bill.payment_status}` : ''}
            </div>
          </div>
        </div>

        {/* Customer Info */}
        <div
          style={{
            background: '#f8fafc',
            padding: '12px 14px',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: '10px'
          }}
        >
          <div style={{ fontSize: '12.5px', lineHeight: 1.55 }}>
            <div>
              Customer: <strong style={{ color: '#0f172a' }}>{bill.customer_name || 'Walk-in Customer'}</strong>
            </div>
            {bill.customer_phone && (
              <div>
                Phone: <strong>{bill.customer_phone}</strong>
              </div>
            )}
            {bill.customer_email && (
              <div>
                Email: <strong>{bill.customer_email}</strong>
              </div>
            )}
            {shippingAddrText && (
              <div style={{ color: '#475569', marginTop: '2px' }}>
                Address: {shippingAddrText}
              </div>
            )}
            {bill.notes && (
              <div style={{ color: '#64748b', fontSize: '11.5px', marginTop: '2px' }}>
                Note: {bill.notes}
              </div>
            )}
          </div>

          {cleanPhoneDigits.length >= 10 && (
            <div style={{ display: 'flex', gap: '6px' }}>
              <a
                href={`https://wa.me/${waPhone}`}
                target="_blank"
                rel="noopener noreferrer"
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  background: '#25D366',
                  color: '#ffffff',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
              >
                WhatsApp
              </a>
              <a
                href={`tel:${bill.customer_phone}`}
                style={{
                  padding: '5px 10px',
                  borderRadius: '6px',
                  background: '#0284c7',
                  color: '#ffffff',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  textDecoration: 'none'
                }}
              >
                Call
              </a>
            </div>
          )}
        </div>

        {/* Line Items */}
        <div>
          <h4 style={{ fontSize: '12.5px', fontWeight: 800, color: '#334155', margin: '0 0 8px', textTransform: 'uppercase' }}>
            Billed Items ({bill.items_count || items.reduce((s, it) => s + (Number(it.quantity) || 1), 0)})
          </h4>

          {loading ? (
            <div style={{ padding: '24px', textAlign: 'center', color: '#64748b', fontSize: '12.5px' }}>
              Loading bill items...
            </div>
          ) : items.length === 0 ? (
            <div style={{ padding: '18px', textAlign: 'center', color: '#64748b', fontSize: '12.5px', background: '#f8fafc', borderRadius: '8px' }}>
              {bill.items_summary || 'No item breakdown stored for this bill.'}
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px', maxHeight: '250px', overflowY: 'auto' }}>
              {items.map((it, idx) => {
                const imgUrl = resolveAdminImageUrl(it.image_url || it.image || '/assets/brand-logo.png');
                const unitPrice = Number(it.price || 0);
                const qty = Number(it.quantity || 1);
                const lineTotal = Number(it.total !== undefined ? it.total : unitPrice * qty);
                return (
                  <div
                    key={it.id || `${it.product_id || idx}-${idx}`}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: '10px',
                      padding: '8px 12px',
                      background: '#ffffff',
                      borderRadius: '8px',
                      border: '1px solid #e2e8f0'
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', gap: '10px', minWidth: 0 }}>
                      <button
                        type="button"
                        onClick={() =>
                          onPreviewImage?.({
                            url: imgUrl,
                            name: it.product_name || 'Product Image',
                            variant: [it.variant_info, it.sku ? `SKU: ${it.sku}` : ''].filter(Boolean).join(' · ')
                          })
                        }
                        title="Click to enlarge product image"
                        style={{
                          padding: 0,
                          border: '1px solid #cbd5e1',
                          borderRadius: '6px',
                          overflow: 'hidden',
                          background: '#f8fafc',
                          cursor: 'zoom-in',
                          flexShrink: 0
                        }}
                      >
                        <img
                          src={imgUrl}
                          alt={it.product_name || 'Product'}
                          loading="lazy"
                          decoding="async"
                          onError={(e) => {
                            e.currentTarget.onerror = null;
                            e.currentTarget.src = '/assets/brand-logo.png';
                          }}
                          style={{ width: '42px', height: '46px', objectFit: 'cover', display: 'block' }}
                        />
                      </button>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 800, fontSize: '13px', color: '#0f172a' }}>
                          {qty}x {it.product_name}
                        </div>
                        <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                          {[
                            it.variant_info,
                            it.sku ? `SKU: ${it.sku}` : '',
                            unitPrice > 0 ? `Rate: ₹${unitPrice.toFixed(2)}` : ''
                          ].filter(Boolean).join(' · ')}
                        </div>
                      </div>
                    </div>
                    <strong style={{ fontSize: '13.5px', color: '#0f172a', whiteSpace: 'nowrap' }}>
                      ₹{lineTotal.toFixed(2)}
                    </strong>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Bill Summary Totals */}
        <div
          style={{
            background: '#f8fafc',
            borderRadius: '8px',
            border: '1px solid #e2e8f0',
            padding: '10px 14px',
            fontSize: '12.5px',
            display: 'flex',
            flexDirection: 'column',
            gap: '4px'
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
            <span>Subtotal</span>
            <strong>₹{subtotalAmount.toFixed(2)}</strong>
          </div>
          {discountAmount > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#b91c1c' }}>
              <span>Discount</span>
              <strong>-₹{discountAmount.toFixed(2)}</strong>
            </div>
          )}
          {(cgst > 0 || sgst > 0 || igst > 0) && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
              <span>{igst > 0 ? 'IGST' : 'GST (CGST + SGST)'}</span>
              <strong>₹{(igst > 0 ? igst : cgst + sgst).toFixed(2)}</strong>
            </div>
          )}
          {shipping > 0 && (
            <div style={{ display: 'flex', justifyContent: 'space-between', color: '#475569' }}>
              <span>Shipping</span>
              <strong>₹{shipping.toFixed(2)}</strong>
            </div>
          )}
          <div
            style={{
              display: 'flex',
              justifyContent: 'space-between',
              paddingTop: '6px',
              marginTop: '4px',
              borderTop: '1px solid #cbd5e1',
              fontSize: '14px',
              fontWeight: 900,
              color: '#065935'
            }}
          >
            <span>Total Paid / Billed</span>
            <span>₹{totalAmount.toFixed(2)}</span>
          </div>
        </div>

        {/* Footer Actions */}
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px', flexWrap: 'wrap', paddingTop: '4px' }}>
          {isPOS && onEditPOS && (
            <button
              type="button"
              onClick={() => {
                const target = bill;
                onClose();
                onEditPOS(target);
              }}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                border: 'none',
                background: '#b45309',
                color: '#ffffff',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              Edit Bill in POS
            </button>
          )}
          <Link
            href={`/orders?search=${encodeURIComponent(bill.order_number || '')}`}
            onClick={onClose}
            style={{
              padding: '8px 14px',
              borderRadius: '6px',
              border: '1px solid #065935',
              background: '#ecfdf5',
              color: '#065935',
              fontSize: '12px',
              fontWeight: 800,
              textDecoration: 'none'
            }}
          >
            Open in Orders
          </Link>
          <button
            type="button"
            onClick={onClose}
            className="admin-btn admin-btn-outline"
            style={{ padding: '8px 14px', fontSize: '12px' }}
          >
            Close
          </button>
        </div>
      </div>
    </Modal>
  );
}

export default BillPreviewModal;
