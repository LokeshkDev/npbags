'use client';

import React from 'react';

export function PosStaffModal({
  salespersons,
  editingStaffId,
  setEditingStaffId,
  editStaffName,
  setEditStaffName,
  editStaffCode,
  setEditStaffCode,
  editStaffPhone,
  setEditStaffPhone,
  editStaffCommission,
  setEditStaffCommission,
  savingStaff,
  selectedSalespersonId,
  setSelectedSalespersonId,
  saveSalespersonId,
  newStaffName,
  setNewStaffName,
  newStaffCode,
  setNewStaffCode,
  newStaffPhone,
  setNewStaffPhone,
  newStaffCommission,
  setNewStaffCommission,
  onStartEditStaff,
  onUpdateStaff,
  onDeleteStaff,
  onAddStaff,
  onClose,
  showToast
}) {
  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        background: 'rgba(15, 23, 42, 0.7)',
        backdropFilter: 'blur(3px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 99999,
        padding: '20px'
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        style={{
          background: '#ffffff',
          borderRadius: '16px',
          maxWidth: '520px',
          width: '100%',
          boxShadow: '0 25px 60px rgba(0,0,0,0.3)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column'
        }}
      >
        <div
          style={{
            padding: '16px 22px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: '#f8fafc'
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: '16px', fontWeight: 800, color: '#0f172a' }}>
              Manage Sales Staff
            </h3>
            <p style={{ margin: '3px 0 0', fontSize: '11.5px', color: '#64748b' }}>
              Assign sales attribution &amp; track employee commissions
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'none',
              border: 'none',
              fontSize: '18px',
              fontWeight: 700,
              color: '#64748b',
              cursor: 'pointer',
              padding: '4px 8px',
              borderRadius: '6px'
            }}
          >
            ✕
          </button>
        </div>

        <div style={{ padding: '16px 22px', maxHeight: '240px', overflowY: 'auto' }}>
          <div style={{ fontSize: '11px', fontWeight: 700, color: '#64748b', textTransform: 'uppercase', letterSpacing: '0.05em', marginBottom: '8px' }}>
            Active Salespersons ({salespersons.length})
          </div>
          {salespersons.length === 0 ? (
            <div style={{ padding: '16px', textAlign: 'center', color: '#94a3b8', fontSize: '12px' }}>
              No sales staff recorded yet.
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
              {salespersons.map(staff => {
                const isEditing = editingStaffId === staff.id;
                const commVal = staff.commission_percent !== undefined ? staff.commission_percent : (staff.commission_rate || 0);

                return (
                  <div
                    key={staff.id}
                    style={{
                      padding: '10px 14px',
                      background: isEditing ? '#fefce8' : '#f8fafc',
                      border: `1px solid ${isEditing ? '#fde047' : '#e2e8f0'}`,
                      borderRadius: '8px',
                      display: 'flex',
                      flexDirection: isEditing ? 'column' : 'row',
                      alignItems: isEditing ? 'stretch' : 'center',
                      justifyContent: 'space-between',
                      gap: '10px'
                    }}
                  >
                    {isEditing ? (
                      <div style={{ display: 'flex', flexDirection: 'column', gap: '8px' }}>
                        <div style={{ fontSize: '11px', fontWeight: 800, color: '#b45309' }}>
                          EDIT STAFF MEMBER #{staff.id}
                        </div>
                        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '8px' }}>
                          <input
                            type="text"
                            placeholder="Staff Name"
                            value={editStaffName}
                            onChange={(e) => setEditStaffName(e.target.value)}
                            style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                          />
                          <input
                            type="text"
                            placeholder="Staff Code"
                            maxLength={50}
                            value={editStaffCode}
                            onChange={(e) => setEditStaffCode(e.target.value)}
                            style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                          />
                          <input
                            type="tel"
                            placeholder="Phone"
                            value={editStaffPhone}
                            onChange={(e) => setEditStaffPhone(e.target.value)}
                            style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                          />
                          <input
                            type="number"
                            step="0.1"
                            min="0"
                            placeholder="Comm. %"
                            value={editStaffCommission}
                            onChange={(e) => setEditStaffCommission(e.target.value)}
                            style={{ padding: '6px 8px', borderRadius: '5px', border: '1px solid #cbd5e1', fontSize: '12px' }}
                          />
                        </div>
                        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '6px', marginTop: '2px' }}>
                          <button
                            type="button"
                            onClick={() => setEditingStaffId(null)}
                            style={{ padding: '5px 10px', borderRadius: '5px', background: '#f1f5f9', border: '1px solid #cbd5e1', fontSize: '11px', fontWeight: 700, cursor: 'pointer' }}
                          >
                            Cancel
                          </button>
                          <button
                            type="button"
                            disabled={savingStaff}
                            onClick={() => onUpdateStaff(staff.id)}
                            style={{ padding: '5px 14px', borderRadius: '5px', background: '#065935', color: '#fff', border: 'none', fontSize: '11px', fontWeight: 800, cursor: 'pointer' }}
                          >
                            {savingStaff ? 'Saving...' : 'Save Changes'}
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div>
                          <div style={{ fontSize: '13px', fontWeight: 700, color: '#0f172a' }}>
                            {staff.name} {staff.code ? <span style={{ fontSize: '10.5px', color: '#64748b', fontWeight: 600 }}>({staff.code})</span> : null}
                          </div>
                          <div style={{ fontSize: '11px', color: '#64748b' }}>
                            {staff.phone || 'No phone'} • Commission: <strong style={{ color: '#065935' }}>{commVal}%</strong>
                          </div>
                        </div>
                        <div style={{ display: 'flex', alignItems: 'center', gap: '6px' }}>
                          <button
                            type="button"
                            onClick={() => {
                              const staffId = String(staff.id);
                              setSelectedSalespersonId(staffId);
                              saveSalespersonId(staffId);
                              onClose();
                              showToast(`Selected: ${staff.name}`, 'success');
                            }}
                            style={{
                              padding: '5px 10px',
                              borderRadius: '6px',
                              background: selectedSalespersonId === String(staff.id) ? '#065935' : '#ffffff',
                              color: selectedSalespersonId === String(staff.id) ? '#ffffff' : '#065935',
                              border: '1px solid #065935',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            {selectedSalespersonId === String(staff.id) ? 'Selected' : 'Select'}
                          </button>

                          <button
                            type="button"
                            onClick={() => onStartEditStaff(staff)}
                            title="Edit staff name & commission"
                            style={{
                              padding: '5px 8px',
                              borderRadius: '6px',
                              background: '#f8fafc',
                              color: '#334155',
                              border: '1px solid #cbd5e1',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            Edit
                          </button>

                          <button
                            type="button"
                            onClick={() => onDeleteStaff(staff)}
                            title="Delete staff"
                            style={{
                              padding: '5px 7px',
                              borderRadius: '6px',
                              background: '#fef2f2',
                              color: '#dc2626',
                              border: '1px solid #fee2e2',
                              fontSize: '11px',
                              fontWeight: 700,
                              cursor: 'pointer'
                            }}
                          >
                            ✕
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div style={{ padding: '6px 22px 10px', display: 'flex', justifyContent: 'flex-end', background: '#f8fafc', borderTop: '1px solid #f1f5f9' }}>
          <a
            href="/salespersons"
            target="_blank"
            style={{ fontSize: '11px', fontWeight: 800, color: '#065935', textDecoration: 'none' }}
          >
            📊 Open Full Sales Staff Reports &rarr;
          </a>
        </div>

        <form onSubmit={onAddStaff} style={{ padding: '16px 22px', borderTop: '1px solid #e2e8f0', background: '#fafaf9' }}>
          <div style={{ fontSize: '12px', fontWeight: 800, color: '#0f172a', marginBottom: '10px' }}>
            Add New Staff Member
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px', marginBottom: '12px' }}>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                FULL NAME *
              </label>
              <input
                type="text"
                required
                placeholder="e.g. Priya S."
                value={newStaffName}
                onChange={(e) => setNewStaffName(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: '12.5px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  outline: 'none'
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                STAFF CODE
              </label>
              <input
                type="text"
                placeholder="Auto (SP-0000)"
                maxLength={50}
                value={newStaffCode}
                onChange={(e) => setNewStaffCode(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: '12.5px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  outline: 'none'
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                PHONE NUMBER
              </label>
              <input
                type="tel"
                placeholder="10-digit mobile"
                value={newStaffPhone}
                onChange={(e) => setNewStaffPhone(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: '12.5px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  outline: 'none'
                }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: '10.5px', fontWeight: 700, color: '#475569', marginBottom: '4px' }}>
                COMM. %
              </label>
              <input
                type="number"
                step="0.1"
                min="0"
                placeholder="2.0"
                value={newStaffCommission}
                onChange={(e) => setNewStaffCommission(e.target.value)}
                style={{
                  width: '100%',
                  padding: '8px 10px',
                  fontSize: '12.5px',
                  borderRadius: '6px',
                  border: '1px solid #cbd5e1',
                  outline: 'none'
                }}
              />
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button
              type="button"
              onClick={onClose}
              style={{
                padding: '8px 14px',
                borderRadius: '6px',
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                fontSize: '12px',
                fontWeight: 700,
                cursor: 'pointer'
              }}
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={savingStaff}
              style={{
                padding: '8px 18px',
                borderRadius: '6px',
                background: '#065935',
                color: '#ffffff',
                border: 'none',
                fontSize: '12px',
                fontWeight: 800,
                cursor: savingStaff ? 'not-allowed' : 'pointer'
              }}
            >
              {savingStaff ? 'Saving...' : '+ Add Staff'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default PosStaffModal;
