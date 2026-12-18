'use client';

import React from 'react';

export function HeldBillsModal({
  heldBills,
  loadingHeldBills,
  resumedHeldId,
  selectedHeldIndex,
  setSelectedHeldIndex,
  onClose,
  onResumeHeldBill,
  onCancelHeldBill,
  onRefresh
}) {
  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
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
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '12px',
          width: '760px',
          maxWidth: '100%',
          maxHeight: '82vh',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          boxShadow: '0 24px 60px rgba(0,0,0,0.28)'
        }}
      >
        <div style={{ padding: '16px 20px', background: '#0f172a', color: '#ffffff', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div>
            <div style={{ fontSize: '15px', fontWeight: 900, letterSpacing: '0.04em', display: 'flex', alignItems: 'center', gap: '8px' }}>
              <span>HELD BILLS QUEUE</span>
              <span style={{ fontSize: '11px', fontWeight: 800, background: '#b45309', color: '#ffffff', padding: '2px 8px', borderRadius: '12px' }}>
                {heldBills.length} / 15 SLOTS IN USE
              </span>
            </div>
            <div style={{ fontSize: '11.5px', color: '#cbd5e1', marginTop: '3px' }}>
              Unfinished bills are parked here automatically. Resume any bill to complete checkout, or remove it when no longer needed.
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{ background: 'transparent', border: '1px solid #64748b', color: '#e2e8f0', borderRadius: '6px', padding: '6px 12px', fontWeight: 800, cursor: 'pointer' }}
          >
            CLOSE
          </button>
        </div>

        <div style={{ padding: '14px 20px', overflowY: 'auto', flex: 1, background: '#f8fafc' }}>
          {loadingHeldBills ? (
            <div style={{ padding: '30px', textAlign: 'center', color: '#64748b', fontWeight: 700 }}>Loading held bills...</div>
          ) : heldBills.length === 0 ? (
            <div style={{ padding: '36px 20px', textAlign: 'center', color: '#64748b' }}>
              <div style={{ fontSize: '15px', fontWeight: 900, color: '#0f172a', marginBottom: '4px' }}>NO HELD BILLS</div>
              <div style={{ fontSize: '12.5px' }}>Click <strong>HOLD &amp; NEW BILL [F8]</strong> while billing to park up to 15 customer carts here.</div>
            </div>
          ) : (
            heldBills.map((bill, idx) => {
              const billDate = bill.created_at ? new Date(bill.created_at) : null;
              const itemCount = Array.isArray(bill.items)
                ? bill.items.reduce((sum, item) => sum + (Number(item.quantity) || 1), 0)
                : 0;
              const isCurrent = resumedHeldId === bill.id;
              const isSelected = selectedHeldIndex === idx;
              return (
                <div
                  key={bill.id}
                  onClick={() => setSelectedHeldIndex(idx)}
                  style={{
                    background: isSelected ? '#f0fdf4' : '#ffffff',
                    border: isSelected ? '2px solid #065935' : (isCurrent ? '2px solid #b45309' : '1px solid #e2e8f0'),
                    borderRadius: '8px',
                    padding: '12px 14px',
                    marginBottom: '10px',
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: '12px',
                    alignItems: 'center',
                    cursor: 'pointer',
                    boxShadow: isSelected ? '0 4px 14px rgba(6, 89, 53, 0.16)' : 'none',
                    transition: 'all 0.15s ease'
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
                      <span style={{ fontSize: '10.5px', fontWeight: 900, color: isSelected ? '#065935' : '#64748b', background: isSelected ? '#dcfce7' : '#f1f5f9', padding: '2px 6px', borderRadius: '4px' }}>
                        SLOT #{idx + 1} {idx < 9 ? `[Key ${idx + 1}]` : ''}
                      </span>
                      {isSelected && (
                        <span style={{ fontSize: '10px', fontWeight: 900, background: '#065935', color: '#ffffff', padding: '2px 6px', borderRadius: '4px' }}>
                          ▶ SELECTED
                        </span>
                      )}
                      <span style={{ fontSize: '13px', fontWeight: 900, color: '#0f172a' }}>{bill.reference}</span>
                      {isCurrent && (
                        <span style={{ fontSize: '10px', fontWeight: 900, background: '#fef3c7', color: '#b45309', padding: '2px 6px', borderRadius: '4px' }}>
                          ● IN REGISTER
                        </span>
                      )}
                      <span style={{ fontSize: '11px', fontWeight: 800, color: '#15803d', background: '#dcfce7', padding: '2px 7px', borderRadius: '4px' }}>
                        ₹{Number(bill.total_amount || 0).toLocaleString('en-IN')}
                      </span>
                      <span style={{ fontSize: '11px', color: '#64748b', fontWeight: 700 }}>{itemCount} item(s)</span>
                    </div>
                    <div style={{ fontSize: '12px', color: '#334155', fontWeight: 700, marginTop: '4px' }}>
                      {bill.customer_name || 'Walk-in Customer'}
                      {bill.customer_phone ? ` • 📞 ${bill.customer_phone}` : ''}
                      {bill.sales_person_name ? ` • 👤 Staff: ${bill.sales_person_name}` : ''}
                    </div>
                    <div style={{ fontSize: '11px', color: '#64748b', marginTop: '2px' }}>
                      {billDate ? billDate.toLocaleString('en-IN') : ''}
                      {Array.isArray(bill.items) && bill.items.length > 0
                        ? ` • ${bill.items.slice(0, 3).map(i => i.product_name || i.name || 'Item').join(', ')}${bill.items.length > 3 ? '…' : ''}`
                        : ''}
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onResumeHeldBill(bill);
                      }}
                      style={{
                        padding: '8px 14px',
                        borderRadius: '6px',
                        background: isCurrent ? '#fef3c7' : (isSelected ? '#065935' : '#047857'),
                        color: isCurrent ? '#92400e' : '#ffffff',
                        border: isCurrent ? '1.5px solid #d97706' : 'none',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px',
                        boxShadow: isSelected ? '0 2px 8px rgba(6, 89, 53, 0.3)' : 'none'
                      }}
                      title="Resume this bill session (Shortcut: Enter or R)"
                    >
                      <span>{isCurrent ? 'IN REGISTER' : 'RESUME'}</span>
                      <span style={{ fontSize: '10px', opacity: 0.9, fontWeight: 800, background: 'rgba(0,0,0,0.18)', padding: '1px 5px', borderRadius: '3px' }}>
                        [ENTER / R]
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onCancelHeldBill(bill);
                      }}
                      style={{
                        padding: '8px 12px',
                        borderRadius: '6px',
                        background: '#ffffff',
                        color: '#dc2626',
                        border: '1.5px solid #fca5a5',
                        fontSize: '12px',
                        fontWeight: 800,
                        cursor: 'pointer',
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '5px'
                      }}
                      title="Cancel / remove this bill (Shortcut: Del or C)"
                    >
                      <span>CANCEL</span>
                      <span style={{ fontSize: '10px', opacity: 0.9, fontWeight: 800, background: '#fee2e2', color: '#991b1b', padding: '1px 5px', borderRadius: '3px' }}>
                        [DEL / C]
                      </span>
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        <div style={{ padding: '10px 20px', borderTop: '1px solid #e2e8f0', background: '#f8fafc', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: '8px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', fontSize: '11px', color: '#475569', fontWeight: 700, flexWrap: 'wrap' }}>
            <span style={{ background: '#e2e8f0', padding: '2px 6px', borderRadius: '4px', color: '#0f172a', fontWeight: 900 }}>⌨️ SHORTCUTS:</span>
            <span><strong style={{ color: '#065935' }}>[Enter]</strong> or <strong style={{ color: '#065935' }}>[R]</strong> Resume</span>
            <span>•</span>
            <span><strong style={{ color: '#dc2626' }}>[Del]</strong> or <strong style={{ color: '#dc2626' }}>[C]</strong> Cancel</span>
            <span>•</span>
            <span><strong>[↑ / ↓]</strong> Navigate</span>
            <span>•</span>
            <span><strong>[1-9]</strong> Select Slot</span>
            <span>•</span>
            <span><strong>[Esc]</strong> Close</span>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: '12px' }}>
            <span style={{ fontSize: '11.5px', color: '#64748b' }}>
              {heldBills.length} active held bill(s) — {15 - heldBills.length} slots available
            </span>
            <button
              type="button"
              onClick={onRefresh}
              style={{ background: 'transparent', border: 'none', color: '#065935', fontSize: '12px', fontWeight: 800, cursor: 'pointer' }}
            >
              REFRESH
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

export default HeldBillsModal;
