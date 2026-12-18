'use client';

import React from 'react';

export function ReprintBillsModal({
  lastCompletedOrder,
  pastBillSearchRef,
  pastBillSearch,
  setPastBillSearch,
  loadingPastBills,
  pastPosBills,
  selectedPastBillIdx,
  setSelectedPastBillIdx,
  thermalSettings,
  onReprintLastBill,
  onLoadPastPosBills,
  onPreviewBill,
  onPrintBill,
  onClose,
  showToast
}) {
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.78)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 100001,
        padding: '20px'
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '14px',
          width: '820px',
          maxWidth: '100%',
          maxHeight: '84vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(0,0,0,0.32)'
        }}
      >
        <div style={{ padding: '16px 20px', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
          <div>
            <div style={{ fontSize: '15px', fontWeight: 900, letterSpacing: '0.03em' }}>
              🖨️ REPRINT PAST POS BILLS [Alt+R]
            </div>
            <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginTop: '2px' }}>
              Select any recent bill to print directly, or press Ctrl+P / Alt+P anytime to reprint the last bill.
            </div>
          </div>
          <div style={{ display: 'flex', gap: '8px', alignItems: 'center' }}>
            {lastCompletedOrder && (
              <button
                type="button"
                onClick={onReprintLastBill}
                style={{
                  padding: '6px 12px',
                  borderRadius: '6px',
                  border: 'none',
                  background: '#16a34a',
                  color: '#ffffff',
                  fontSize: '11.5px',
                  fontWeight: 800,
                  cursor: 'pointer'
                }}
              >
                Reprint Last (#{lastCompletedOrder.order_number})
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '6px 10px',
                borderRadius: '6px',
                border: '1px solid #475569',
                background: 'transparent',
                color: '#e2e8f0',
                fontSize: '12px',
                fontWeight: 800,
                cursor: 'pointer'
              }}
            >
              Close [ESC]
            </button>
          </div>
        </div>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            onLoadPastPosBills(pastBillSearch);
          }}
          style={{ padding: '12px 20px', borderBottom: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', gap: '8px' }}
        >
          <input
            ref={pastBillSearchRef}
            type="text"
            value={pastBillSearch}
            onChange={(e) => {
              const val = e.target.value;
              setPastBillSearch(val);
              onLoadPastPosBills(val);
            }}
            placeholder="Search by bill number, customer name, or mobile..."
            style={{
              flex: 1,
              padding: '9px 12px',
              borderRadius: '7px',
              border: '1.5px solid #cbd5e1',
              fontSize: '13px',
              fontWeight: 600
            }}
          />
          <button
            type="submit"
            style={{
              padding: '9px 16px',
              borderRadius: '7px',
              border: 'none',
              background: '#065935',
              color: '#ffffff',
              fontSize: '12px',
              fontWeight: 800,
              cursor: 'pointer'
            }}
          >
            Search
          </button>
        </form>

        <div style={{ flex: 1, overflowY: 'auto', padding: '12px 20px' }}>
          {loadingPastBills ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#64748b', fontSize: '13px' }}>
              Loading past POS bills...
            </div>
          ) : pastPosBills.length === 0 ? (
            <div style={{ padding: '36px', textAlign: 'center', color: '#94a3b8', fontSize: '13px' }}>
              No past POS bills matched your search.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '8px' }}>
              {pastPosBills.map((bill, idx) => {
                const isSelected = idx === selectedPastBillIdx;
                const itemCount = (bill.items || []).reduce((s, it) => s + Number(it.quantity || 1), 0);
                return (
                  <div
                    key={bill.id || idx}
                    onClick={() => setSelectedPastBillIdx(idx)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '12px',
                      padding: '11px 14px',
                      borderRadius: '9px',
                      border: isSelected ? '2px solid #065935' : '1px solid #e2e8f0',
                      background: isSelected ? '#f0fdf4' : '#ffffff',
                      cursor: 'pointer'
                    }}
                  >
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                        <span style={{ fontFamily: 'monospace', fontWeight: 900, fontSize: '13.5px', color: '#065935' }}>
                          {bill.order_number}
                        </span>
                        <span style={{ fontSize: '11px', fontWeight: 700, color: '#64748b' }}>
                          {bill.created_at
                            ? new Date(bill.created_at).toLocaleString('en-IN', {
                                timeZone: 'Asia/Kolkata',
                                day: '2-digit',
                                month: 'short',
                                hour: '2-digit',
                                minute: '2-digit'
                              })
                            : ''}
                        </span>
                        <span style={{ padding: '1px 7px', borderRadius: '4px', fontSize: '10.5px', fontWeight: 800, background: '#f1f5f9', color: '#334155', textTransform: 'uppercase' }}>
                          {bill.payment_method || 'Cash'}
                        </span>
                      </div>
                      <div style={{ fontSize: '12.5px', fontWeight: 700, color: '#0f172a', marginTop: '3px' }}>
                        {bill.customer_name || 'Walk-in Customer'} {bill.customer_phone ? `· ${bill.customer_phone}` : ''}
                      </div>
                      <div style={{ fontSize: '11px', color: '#64748b', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                        {itemCount} unit(s): {(bill.items || []).map((i) => `${i.quantity}x ${i.product_name}`).join(', ')}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexShrink: 0 }}>
                      <strong style={{ fontSize: '14px', color: '#0f172a', marginRight: '4px' }}>
                        ₹{Number(bill.total_amount || 0).toLocaleString('en-IN', { minimumFractionDigits: 2 })}
                      </strong>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onClose();
                          onPreviewBill(bill);
                        }}
                        style={{
                          padding: '7px 11px',
                          borderRadius: '6px',
                          border: '1px solid #cbd5e1',
                          background: '#ffffff',
                          color: '#334155',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        Preview
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onPrintBill(bill, thermalSettings, true);
                          showToast(`🖨️ Reprinting Bill #${bill.order_number || bill.id}`, 'success', 2500);
                        }}
                        style={{
                          padding: '7px 13px',
                          borderRadius: '6px',
                          border: 'none',
                          background: '#065935',
                          color: '#ffffff',
                          fontSize: '11.5px',
                          fontWeight: 800,
                          cursor: 'pointer'
                        }}
                      >
                        🖨️ Reprint
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ padding: '10px 20px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11.5px', color: '#64748b' }}>
          <span>↑ ↓ Select · Enter Reprint · Ctrl+P Reprint Selected · Esc Close</span>
          <strong>{pastPosBills.length} bill(s)</strong>
        </div>
      </div>
    </div>
  );
}

export default ReprintBillsModal;
