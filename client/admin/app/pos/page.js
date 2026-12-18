'use client';

import React, { useEffect, useState, useMemo } from 'react';
import dynamic from 'next/dynamic';
import { Sidebar } from '../../components/Sidebar';
import { Topbar } from '../../components/Topbar';
import { Icon } from '../../components/Icons';
import { PaginationBar, usePagination } from '../../components/PaginationBar';

const Modal = dynamic(() => import('../../components/Modal').then((m) => m.Modal), { ssr: false });
import { usePOSModal } from '../../lib/pos-modal-context';
import { getAdminOrders, getAdminStoreSettings } from '../../lib/api';
import { printThermalReceipt as printSharedThermalReceipt, warmupThermalPrintFrame } from '../../lib/thermalReceipt';

export default function POSBillingPage() {
  const { openPOS, isPOSOpen } = usePOSModal();
  const [walkinBills, setWalkinBills] = useState([]);
  const [storeSettings, setStoreSettings] = useState(null);
  const [loading, setLoading] = useState(true);
  const [selectedBill, setSelectedBill] = useState(null);
  const billsPagination = usePagination(walkinBills, 10);
  const paginatedWalkinBills = billsPagination.paginatedItems;

  // Auto-launch full-screen POS register once on page visit
  const hasAutoOpenedRef = React.useRef(false);
  useEffect(() => {
    if (!hasAutoOpenedRef.current) {
      hasAutoOpenedRef.current = true;
      openPOS();
    }
  }, [openPOS]);

  // Load store settings and Walk-in POS bills
  const loadPOSBills = () => {
    setLoading(true);
    Promise.all([
      getAdminStoreSettings().catch(() => null),
      getAdminOrders({ limit: 100 }).catch(() => ({ orders: [] }))
    ]).then(([settings, ordersRes]) => {
      if (settings) setStoreSettings(settings);
      const orders = ordersRes?.orders || ordersRes || [];
      if (Array.isArray(orders)) {
        const posOrders = orders.filter(o => (o.order_type || '').toLowerCase() === 'pos');
        setWalkinBills(posOrders);
      }
      setLoading(false);
    });
  };

  useEffect(() => {
    warmupThermalPrintFrame();
    loadPOSBills();
    const handleOrderUpdated = (e) => {
      const detail = e?.detail;
      if (detail && (detail.order_number || detail.order_id || detail.id)) {
        setWalkinBills(prev => {
          const normalized = {
            ...detail,
            id: detail.id || detail.order_id,
            order_type: detail.order_type || 'pos',
            order_status: detail.order_status || 'delivered',
            created_at: detail.created_at || new Date().toISOString()
          };
          const filtered = prev.filter(o => String(o.id) !== String(normalized.id));
          return [normalized, ...filtered];
        });
      }
      loadPOSBills();
    };
    window.addEventListener('np_order_updated', handleOrderUpdated);
    return () => window.removeEventListener('np_order_updated', handleOrderUpdated);
  }, []);

  // Shortcut key on /pos page when full-screen modal is closed: Ctrl+P or Alt+P reprints last bill
  useEffect(() => {
    if (isPOSOpen) return undefined;
    const onKeyDown = (e) => {
      if ((e.ctrlKey || e.metaKey || e.altKey) && !e.shiftKey && (e.key === 'p' || e.key === 'P')) {
        e.preventDefault();
        if (walkinBills.length > 0) {
          printThermalReceipt(walkinBills[0]);
        } else {
          window.alert('No past POS bills available to reprint.');
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPOSOpen, walkinBills, storeSettings]);

  // Calculate Walk-in Financial Statistics
  const posStats = useMemo(() => {
    const totalCount = walkinBills.length;
    const totalAmount = walkinBills.reduce((sum, b) => sum + Number(b.total_amount || 0), 0);
    const cashCount = walkinBills.filter(b => (b.payment_method || '').toLowerCase() === 'cash').length;
    const upiCount = walkinBills.filter(b => (b.payment_method || '').toLowerCase() === 'upi').length;
    return {
      totalCount,
      totalAmount,
      cashCount,
      upiCount
    };
  }, [walkinBills]);

  // Print pure solid black thermal receipt via shared persistent offscreen iframe
  const printThermalReceipt = (order) => {
    printSharedThermalReceipt(order);
  };

  // WhatsApp bill trigger
  const handleSendWhatsApp = (order) => {
    let phone = order.customer_phone || '';
    if (!phone || !phone.trim()) {
      const input = prompt(`Enter customer WhatsApp number for Bill #${order.order_number}:`, '');
      if (!input || !input.trim()) return;
      phone = input.trim();
    }
    const cleanPhone = phone.replace(/\D/g, '');
    const phoneWithCode = cleanPhone.length === 10 ? `91${cleanPhone}` : cleanPhone;

    const itemsList = (order.items || []).map(i => `${i.quantity}x ${i.product_name}`).join(', ');
    const text =
      `*NP GRAND SHOPPING* - In-Store POS Bill\n\n` +
      `Hello ${order.customer_name || 'Valued Customer'},\n\n` +
      `*Bill No:* ${order.order_number}\n` +
      `*Amount Paid:* Rs. ${Number(order.total_amount).toFixed(2)} (${(order.payment_method || 'Cash').toUpperCase()})\n` +
      `*Items Billed:* ${itemsList || 'Handbag Collection'}\n\n` +
      `Thank you for shopping with us! Visit again:\nhttps://www.npgrandshopping.com\nPhone: +91 97909 04504`;

    window.open(`https://wa.me/${phoneWithCode}?text=${encodeURIComponent(text)}`, '_blank');
  };

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar title="POS Billing Counter" />

        <div className="admin-content">
          {/* Top Banner Card */}
          <div
            style={{
              background: '#065935',
              borderRadius: '14px',
              padding: '28px 32px',
              color: '#ffffff',
              marginBottom: '24px',
              boxShadow: '0 4px 20px rgba(6, 89, 53, 0.2)',
              display: 'flex',
              justifyContent: 'space-between',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: '20px'
            }}
          >
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, letterSpacing: '0.1em', opacity: 0.85, marginBottom: '6px' }}>
                RETAIL CASH REGISTER
              </div>
              <h1 style={{ fontSize: '24px', fontWeight: 900, margin: '0 0 6px', letterSpacing: '-0.01em' }}>
                Omnichannel POS Billing Counter
              </h1>
              <p style={{ fontSize: '13.5px', opacity: 0.9, margin: 0, maxWidth: '540px', lineHeight: 1.5 }}>
                Full-screen width billing popup with instant hardware barcode scanning, GST 18% calculation, cash change counter, and thermal receipt printing.
              </p>
            </div>

            {/* Launch Full-Screen Button */}
            <button
              type="button"
              onClick={openPOS}
              style={{
                background: '#ffffff',
                color: '#065935',
                border: 'none',
                borderRadius: '8px',
                padding: '13px 26px',
                fontSize: '14px',
                fontWeight: 900,
                cursor: 'pointer',
                letterSpacing: '0.03em',
                boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                transition: 'transform 0.15s ease'
              }}
            >
              LAUNCH FULL-SCREEN REGISTER
            </button>
          </div>

          {/* Quick Info & Register Status Cards */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: '16px', marginBottom: '24px' }}>
            <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '18px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', letterSpacing: '0.04em', marginBottom: '6px' }}>
                TOTAL WALK-IN BILLS RECORDED
              </div>
              <div style={{ fontSize: '26px', fontWeight: 900, color: '#065935' }}>
                {posStats.totalCount}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                Cash: <strong>{posStats.cashCount}</strong> &bull; UPI/Card: <strong>{posStats.upiCount}</strong>
              </div>
            </div>

            <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '18px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', letterSpacing: '0.04em', marginBottom: '6px' }}>
                TOTAL WALK-IN SALES AMOUNT
              </div>
              <div style={{ fontSize: '26px', fontWeight: 900, color: '#0f172a' }}>
                ₹{posStats.totalAmount.toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div style={{ fontSize: '12px', color: '#065935', fontWeight: 700, marginTop: '2px' }}>
                Active Register Revenue
              </div>
            </div>

            <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '18px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', letterSpacing: '0.04em', marginBottom: '6px' }}>
                REGISTER LOCATION &amp; CONTACT
              </div>
              <div style={{ fontSize: '14.5px', fontWeight: 800, color: '#0f172a' }}>
                {storeSettings?.store_name || 'NP Grand Shopping'}
              </div>
              <div style={{ fontSize: '12px', color: '#64748b', marginTop: '2px' }}>
                {storeSettings?.address || 'Thiruvallur & Manali'}
              </div>
            </div>

            <div style={{ background: '#ffffff', borderRadius: '12px', border: '1px solid #e2e8f0', padding: '18px', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#64748b', letterSpacing: '0.04em', marginBottom: '6px' }}>
                KEYBOARD SHORTCUTS
              </div>
              <div style={{ fontSize: '12px', color: '#1e293b', display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '4px' }}>
                <div><strong>[F2]</strong> Focus Scan</div>
                <div><strong>[F4]</strong> Complete Sale</div>
                <div><strong>[F9]</strong> Clear Cart</div>
                <div><strong>[Ctrl+P]</strong> Reprint Last</div>
                <div><strong>[Alt+R]</strong> Past Bills</div>
                <div><strong>[ESC]</strong> Close Popup</div>
              </div>
            </div>
          </div>

          {/* SECTION: ALL WALK-IN & POS BILLS LIST */}
          <div style={{ background: '#ffffff', borderRadius: '14px', border: '1px solid #e2e8f0', overflow: 'hidden', boxShadow: '0 2px 8px rgba(0,0,0,0.02)' }}>
            <div style={{ padding: '16px 20px', borderBottom: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '12px' }}>
              <div>
                <h2 style={{ fontSize: '15px', fontWeight: 800, color: '#0f172a', margin: '0 0 2px' }}>
                  RECENT WALK-IN &amp; POS BILLS ({walkinBills.length})
                </h2>
                <p style={{ fontSize: '12.5px', color: '#64748b', margin: 0 }}>
                  Active in-store sales billed through the POS counter register.
                </p>
              </div>

              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button
                  type="button"
                  disabled={walkinBills.length === 0}
                  onClick={() => walkinBills[0] && printThermalReceipt(walkinBills[0])}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    background: walkinBills.length > 0 ? '#ecfdf5' : '#f1f5f9',
                    color: walkinBills.length > 0 ? '#065935' : '#94a3b8',
                    border: walkinBills.length > 0 ? '1px solid #86efac' : '1px solid #e2e8f0',
                    fontSize: '12px',
                    fontWeight: 800,
                    cursor: walkinBills.length > 0 ? 'pointer' : 'not-allowed'
                  }}
                  title="Reprint the most recent POS bill [Ctrl+P or Alt+P]"
                >
                  🖨️ Reprint Last Bill [Ctrl+P]
                </button>
                <button
                  type="button"
                  onClick={loadPOSBills}
                  style={{
                    padding: '6px 12px',
                    borderRadius: '6px',
                    background: '#f8fafc',
                    border: '1px solid #cbd5e1',
                    fontSize: '12px',
                    fontWeight: 700,
                    cursor: 'pointer'
                  }}
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={openPOS}
                  style={{
                    background: '#065935',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '7px 16px',
                    fontSize: '12.5px',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  + New Bill
                </button>
              </div>
            </div>

            {loading ? (
              <div style={{ padding: '40px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
                Loading walk-in bills...
              </div>
            ) : walkinBills.length === 0 ? (
              <div style={{ padding: '50px 20px', textAlign: 'center', color: '#64748b' }}>
                <div style={{ fontSize: '15px', fontWeight: 700, color: '#0f172a', marginBottom: '6px' }}>
                  No Walk-in Bills Yet
                </div>
                <div style={{ fontSize: '13px', marginBottom: '14px' }}>
                  Click <strong>New Bill</strong> or <strong>Launch Full-Screen Register</strong> above to bill walk-in customers.
                </div>
                <button
                  type="button"
                  onClick={openPOS}
                  style={{
                    background: '#065935',
                    color: '#ffffff',
                    border: 'none',
                    borderRadius: '6px',
                    padding: '8px 20px',
                    fontSize: '13px',
                    fontWeight: 800,
                    cursor: 'pointer'
                  }}
                >
                  Start Billing
                </button>
              </div>
            ) : (
              <div style={{ overflowX: 'auto' }}>
                <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: '13px' }}>
                  <thead>
                    <tr style={{ background: '#f8fafc', borderBottom: '1px solid #e2e8f0', color: '#475569', fontSize: '11px', fontWeight: 800, textAlign: 'left' }}>
                      <th style={{ padding: '12px 16px' }}>RECEIPT / BILL #</th>
                      <th style={{ padding: '12px 16px' }}>DATE &amp; TIME</th>
                      <th style={{ padding: '12px 16px' }}>CUSTOMER</th>
                      <th style={{ padding: '12px 16px' }}>ITEMS SUMMARY</th>
                      <th style={{ padding: '12px 16px' }}>PAYMENT</th>
                      <th style={{ padding: '12px 16px', textAlign: 'right' }}>TOTAL (₹)</th>
                      <th style={{ padding: '12px 16px', textAlign: 'center' }}>ACTIONS</th>
                    </tr>
                  </thead>
                  <tbody>
                    {paginatedWalkinBills.map((b, idx) => (
                      <tr
                        key={b.id || idx}
                        style={{
                          borderBottom: '1px solid #f1f5f9',
                          background: idx % 2 === 0 ? '#ffffff' : '#fcfcfc'
                        }}
                      >
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{ fontFamily: 'monospace', fontWeight: 900, color: '#065935', fontSize: '13px' }}>
                            {b.order_number}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', color: '#64748b', fontSize: '12px' }}>
                          {new Date(b.created_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            hour: '2-digit',
                            minute: '2-digit'
                          })}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontWeight: 800, color: '#0f172a' }}>{b.customer_name}</div>
                          {b.customer_phone && (
                            <div style={{ fontSize: '11px', color: '#065935', fontWeight: 700 }}>
                              {b.customer_phone}
                            </div>
                          )}
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <div style={{ fontSize: '12px', color: '#1e293b' }}>
                            <strong>{(b.items || []).length} item(s)</strong>
                            <div style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: '240px' }}>
                              {(b.items || []).map(i => `${i.quantity}x ${i.product_name}`).join(', ')}
                            </div>
                          </div>
                        </td>
                        <td style={{ padding: '12px 16px' }}>
                          <span style={{ padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 800, background: '#f1f5f9', color: '#1e293b' }}>
                            {(b.payment_method || 'Cash').toUpperCase()}
                          </span>
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'right', fontWeight: 900, fontSize: '13.5px', color: '#065935' }}>
                          ₹{Number(b.total_amount).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                        </td>
                        <td style={{ padding: '12px 16px', textAlign: 'center' }}>
                          <div style={{ display: 'inline-flex', gap: '6px', alignItems: 'center' }}>
                            <button
                              type="button"
                              onClick={() => openPOS(b)}
                              style={{
                                background: '#fffbeb',
                                color: '#b45309',
                                border: '1px solid #fde68a',
                                borderRadius: '6px',
                                padding: '6px 9px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'all 0.15s ease'
                              }}
                              title="Edit Bill in POS Popup"
                            >
                              <Icon name="edit" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => printThermalReceipt(b)}
                              style={{
                                background: '#ecfdf5',
                                color: '#065935',
                                border: '1px solid #a7f3d0',
                                borderRadius: '6px',
                                padding: '6px 9px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'all 0.15s ease'
                              }}
                              title="Print Thermal Receipt"
                            >
                              <Icon name="printer" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleSendWhatsApp(b)}
                              style={{
                                background: '#f0fdf4',
                                color: '#16a34a',
                                border: '1px solid #bbf7d0',
                                borderRadius: '6px',
                                padding: '6px 9px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'all 0.15s ease'
                              }}
                              title="Send Bill via WhatsApp"
                            >
                              <Icon name="whatsapp" size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => setSelectedBill(b)}
                              style={{
                                background: '#f8fafc',
                                color: '#334155',
                                border: '1px solid #cbd5e1',
                                borderRadius: '6px',
                                padding: '6px 9px',
                                cursor: 'pointer',
                                display: 'inline-flex',
                                alignItems: 'center',
                                justifyContent: 'center',
                                transition: 'all 0.15s ease'
                              }}
                              title="View Bill Details"
                            >
                              <Icon name="eye" size={14} />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {!loading && walkinBills.length > 0 && (
              <PaginationBar
                page={billsPagination.page}
                totalItems={billsPagination.totalItems}
                pageSize={billsPagination.pageSize}
                onPageChange={billsPagination.setPage}
                onPageSizeChange={billsPagination.setPageSize}
                itemLabel="bills"
              />
            )}
          </div>
        </div>
      </div>

      {/* Bill Details Modal */}
      <Modal
        isOpen={!!selectedBill}
        onClose={() => setSelectedBill(null)}
        title={`Walk-in Bill: ${selectedBill?.order_number}`}
        maxWidth="600px"
      >
        {selectedBill && (
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '14px', borderBottom: '1px solid #e2e8f0', paddingBottom: '12px' }}>
              <div>
                <span style={{ background: '#ecfdf5', color: '#065935', padding: '2px 8px', borderRadius: '4px', fontSize: '11px', fontWeight: 800 }}>
                  WALK-IN POS BILL
                </span>
                <div style={{ fontSize: '12px', color: '#64748b', marginTop: '4px' }}>
                  Date: {new Date(selectedBill.created_at).toLocaleString('en-IN')}
                </div>
              </div>
              <div style={{ textAlign: 'right' }}>
                <div style={{ fontSize: '11px', color: '#64748b' }}>TOTAL BILLED</div>
                <div style={{ fontSize: '18px', fontWeight: 900, color: '#065935' }}>
                  ₹{Number(selectedBill.total_amount).toFixed(2)}
                </div>
              </div>
            </div>

            <div style={{ background: '#f8fafc', padding: '12px', borderRadius: '8px', border: '1px solid #e2e8f0', marginBottom: '16px' }}>
              <div>Customer: <strong>{selectedBill.customer_name}</strong></div>
              <div>Phone: <strong>{selectedBill.customer_phone || 'Walk-in'}</strong></div>
              <div>Payment Mode: <strong>{(selectedBill.payment_method || 'Cash').toUpperCase()}</strong></div>
            </div>

            <h4 style={{ fontSize: '13px', fontWeight: 800, margin: '0 0 10px' }}>Items</h4>
            <div style={{ display: 'grid', gap: '8px', marginBottom: '16px', maxHeight: '200px', overflowY: 'auto' }}>
              {(selectedBill.items || []).map((it, i) => (
                <div key={i} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 12px', background: '#ffffff', borderRadius: '6px', border: '1px solid #e2e8f0' }}>
                  <div>
                    <div style={{ fontWeight: 800, fontSize: '12.5px' }}>{it.quantity}x {it.product_name}</div>
                    <div style={{ fontSize: '11px', color: '#64748b' }}>Code: {it.sku || it.barcode || 'N/A'}</div>
                  </div>
                  <strong style={{ fontSize: '13px' }}>₹{Number(it.total || (it.quantity * it.price)).toFixed(2)}</strong>
                </div>
              ))}
            </div>

            <div style={{ display: 'flex', gap: '8px', justifyContent: 'flex-end', borderTop: '1px solid #e2e8f0', paddingTop: '14px' }}>
              <button
                type="button"
                onClick={() => printThermalReceipt(selectedBill)}
                style={{ background: '#065935', color: '#ffffff', border: 'none', borderRadius: '6px', padding: '8px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
              >
                Print Thermal Receipt
              </button>
              <button
                type="button"
                onClick={() => handleSendWhatsApp(selectedBill)}
                style={{ background: '#25D366', color: '#ffffff', border: 'none', borderRadius: '6px', padding: '8px 14px', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
              >
                Send WhatsApp Bill
              </button>
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={() => setSelectedBill(null)}
              >
                Close
              </button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
