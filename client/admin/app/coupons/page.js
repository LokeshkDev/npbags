'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { Sidebar } from '../../components/Sidebar';
import { Topbar } from '../../components/Topbar';
import { Icon } from '../../components/Icons';
import { PaginationBar, usePagination } from '../../components/PaginationBar';

const Modal = dynamic(() => import('../../components/Modal').then((m) => m.Modal), { ssr: false });
import { getAdminCoupons, createAdminCoupon, updateAdminCoupon, deleteAdminCoupon } from '../../lib/api';

const EMPTY_COUPON_FORM = {
  code: '',
  discount_type: 'percentage',
  discount_value: 10,
  min_order_amount: 499,
  max_discount: '',
  expiry_date: '',
  is_active: true
};

function formatDateInput(val) {
  if (!val) return '';
  if (typeof val === 'string') return val.trim().slice(0, 10);
  try {
    return new Date(val).toISOString().slice(0, 10);
  } catch (_) {
    return '';
  }
}

export default function AdminCouponsPage() {
  const [coupons, setCoupons] = useState([]);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingCoupon, setEditingCoupon] = useState(null);
  const [formData, setFormData] = useState(EMPTY_COUPON_FORM);
  const [saving, setSaving] = useState(false);
  const couponsPagination = usePagination(coupons, 10);
  const paginatedCoupons = couponsPagination.paginatedItems;

  const loadCoupons = () => {
    getAdminCoupons()
      .then(data => {
        if (Array.isArray(data)) setCoupons(data);
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadCoupons();
  }, []);

  const openCreateModal = () => {
    setEditingCoupon(null);
    setFormData(EMPTY_COUPON_FORM);
    setIsModalOpen(true);
  };

  const openEditModal = (cpn) => {
    setEditingCoupon(cpn);
    setFormData({
      code: cpn.code || '',
      discount_type: String(cpn.discount_type || 'percentage').toLowerCase() === 'fixed' ? 'fixed' : 'percentage',
      discount_value: Number(cpn.discount_value ?? 10),
      min_order_amount: Number(cpn.min_order_amount ?? 0),
      max_discount: cpn.max_discount !== null && cpn.max_discount !== undefined ? String(cpn.max_discount) : '',
      expiry_date: formatDateInput(cpn.expiry_date),
      is_active: cpn.is_active !== false && cpn.is_active !== 0
    });
    setIsModalOpen(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    const payload = {
      code: formData.code.toUpperCase().trim(),
      discount_type: formData.discount_type,
      discount_value: Number(formData.discount_value),
      min_order_amount: formData.min_order_amount !== '' ? Number(formData.min_order_amount) : 0,
      max_discount: formData.max_discount !== '' && formData.max_discount !== null ? Number(formData.max_discount) : null,
      expiry_date: formData.expiry_date || null,
      is_active: Boolean(formData.is_active)
    };

    if (editingCoupon) {
      const snapshot = coupons;
      const targetId = editingCoupon.id;
      setCoupons(prev => prev.map(c => c.id === targetId ? { ...c, ...payload, is_active: payload.is_active ? 1 : 0 } : c));
      setIsModalOpen(false);
      setEditingCoupon(null);
      setFormData(EMPTY_COUPON_FORM);
      updateAdminCoupon(targetId, payload)
        .then(updated => {
          if (updated && updated.id) {
            setCoupons(prev => prev.map(c => c.id === targetId ? updated : c));
          }
        })
        .catch(err => {
          setCoupons(snapshot);
          alert(err.message || 'Error updating coupon');
        });
      return;
    }

    setSaving(true);
    try {
      const created = await createAdminCoupon(payload);
      if (created && created.id) {
        setCoupons(prev => [{ ...payload, ...created, is_active: 1 }, ...prev]);
      } else {
        loadCoupons();
      }
      setIsModalOpen(false);
      setEditingCoupon(null);
      setFormData(EMPTY_COUPON_FORM);
    } catch (err) {
      alert(err.message || 'Error creating coupon');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id) => {
    if (!confirm('Are you sure you want to delete this coupon?')) return;
    const snapshot = coupons;
    setCoupons(prev => prev.filter(c => c.id !== id));
    try {
      await deleteAdminCoupon(id);
    } catch (err) {
      setCoupons(snapshot);
      alert(err.message || 'Error deleting coupon');
    }
  };

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar title="Coupons & Discount Promotions" />

        <div className="admin-content">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--ink)' }}>Promo Codes</h1>
              <p style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '4px' }}>
                Manage checkout discount codes, cart thresholds, and seasonal promotional campaigns.
              </p>
            </div>
            <button
              type="button"
              className="admin-btn admin-btn-primary"
              onClick={openCreateModal}
            >
              <Icon name="plus" size={16} />
              <span>Create Coupon</span>
            </button>
          </div>

          <div className="stat-card" style={{ padding: 0, overflow: 'hidden' }}>
            <table className="admin-table">
              <thead>
                <tr>
                  <th>Promo Code</th>
                  <th>Discount</th>
                  <th>Min Order</th>
                  <th>Max Cap</th>
                  <th>Expires On</th>
                  <th>Status</th>
                  <th style={{ textAlign: 'right' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {coupons.length === 0 ? (
                  <tr>
                    <td colSpan={7} style={{ textAlign: 'center', padding: '36px', color: 'var(--muted)' }}>
                      No active discount coupons found.
                    </td>
                  </tr>
                ) : (
                  paginatedCoupons.map(cpn => (
                    <tr key={cpn.id}>
                      <td style={{ fontWeight: 700, color: 'var(--brand-red)' }}>
                        <span style={{ padding: '4px 8px', background: 'rgba(237, 28, 42, 0.08)', borderRadius: '6px', letterSpacing: '0.5px' }}>
                          {cpn.code}
                        </span>
                      </td>
                      <td style={{ fontWeight: 600 }}>
                        {cpn.discount_type === 'percentage' ? `${cpn.discount_value}% OFF` : `₹${cpn.discount_value} FLAT`}
                      </td>
                      <td>₹{cpn.min_order_amount ?? 0}</td>
                      <td>{cpn.max_discount ? `₹${cpn.max_discount}` : 'No limit'}</td>
                      <td style={{ color: 'var(--muted)', fontSize: '12px' }}>
                        {cpn.expiry_date ? new Date(cpn.expiry_date).toLocaleDateString() : 'Never'}
                      </td>
                      <td>
                        {(() => {
                          const todayStr = new Date(Date.now() + 330 * 60 * 1000).toISOString().slice(0, 10);
                          const expStr = cpn.expiry_date ? String(cpn.expiry_date).slice(0, 10) : '';
                          const isExpired = Boolean(expStr && /^\d{4}-\d{2}-\d{2}$/.test(expStr) && expStr < todayStr);
                          if (cpn.is_active === false || cpn.is_active === 0) {
                            return <span className="badge badge-danger">Inactive</span>;
                          }
                          if (isExpired) {
                            return <span className="badge badge-danger">Expired</span>;
                          }
                          return <span className="badge badge-success">Active</span>;
                        })()}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', gap: '8px', alignItems: 'center' }}>
                          <button
                            type="button"
                            className="admin-btn admin-btn-outline"
                            style={{ color: '#065935', borderColor: '#065935', padding: '4px 10px' }}
                            onClick={() => openEditModal(cpn)}
                            title="Edit Coupon"
                          >
                            <Icon name="edit" size={14} />
                          </button>
                          <button
                            type="button"
                            className="admin-btn admin-btn-outline"
                            style={{ color: 'var(--brand-red)', borderColor: 'var(--brand-red)', padding: '4px 8px' }}
                            onClick={() => handleDelete(cpn.id)}
                            title="Delete Coupon"
                          >
                            <Icon name="trash" size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            <PaginationBar
              page={couponsPagination.page}
              totalItems={couponsPagination.totalItems}
              pageSize={couponsPagination.pageSize}
              onPageChange={couponsPagination.setPage}
              onPageSizeChange={couponsPagination.setPageSize}
              itemLabel="coupons"
            />
          </div>

          {/* Create / Edit Coupon Modal */}
          <Modal
            isOpen={isModalOpen}
            onClose={() => {
              setIsModalOpen(false);
              setEditingCoupon(null);
            }}
            title={editingCoupon ? 'Edit Promo Code' : 'Create New Coupon'}
          >
            <form onSubmit={handleSubmit}>
              <div className="form-group">
                <label className="form-label">Coupon Code (Uppercase)</label>
                <input
                  type="text"
                  className="form-control"
                  placeholder="e.g. FESTIVE20"
                  value={formData.code}
                  onChange={(e) => setFormData({ ...formData, code: e.target.value.toUpperCase() })}
                  required
                />
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Discount Type</label>
                  <select
                    className="form-control"
                    value={formData.discount_type}
                    onChange={(e) => setFormData({ ...formData, discount_type: e.target.value })}
                  >
                    <option value="percentage">Percentage (%)</option>
                    <option value="fixed">Fixed Amount (₹)</option>
                  </select>
                </div>
                <div className="form-group">
                  <label className="form-label">Discount Value</label>
                  <input
                    type="number"
                    min="1"
                    className="form-control"
                    value={formData.discount_value}
                    onChange={(e) => setFormData({ ...formData, discount_value: e.target.value })}
                    required
                  />
                </div>
              </div>

              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Min Cart Value (₹)</label>
                  <input
                    type="number"
                    min="0"
                    className="form-control"
                    value={formData.min_order_amount}
                    onChange={(e) => setFormData({ ...formData, min_order_amount: e.target.value })}
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Max Discount Cap (₹)</label>
                  <input
                    type="number"
                    min="0"
                    className="form-control"
                    placeholder="Optional limit"
                    value={formData.max_discount || ''}
                    onChange={(e) => setFormData({ ...formData, max_discount: e.target.value })}
                  />
                </div>
              </div>

              <div className="form-group">
                <label className="form-label">Expiry Date</label>
                <input
                  type="date"
                  className="form-control"
                  value={formData.expiry_date}
                  onChange={(e) => setFormData({ ...formData, expiry_date: e.target.value })}
                />
              </div>

              {editingCoupon && (
                <div className="form-group" style={{ marginTop: '12px' }}>
                  <label style={{ display: 'inline-flex', alignItems: 'center', gap: '8px', cursor: 'pointer', fontSize: '13.5px', fontWeight: 600 }}>
                    <input
                      type="checkbox"
                      checked={Boolean(formData.is_active)}
                      onChange={(e) => setFormData({ ...formData, is_active: e.target.checked })}
                      style={{ width: '17px', height: '17px', accentColor: '#065935' }}
                    />
                    <span>Coupon Active (allow checkout use)</span>
                  </label>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px', marginTop: '24px' }}>
                <button
                  type="button"
                  className="admin-btn admin-btn-outline"
                  onClick={() => {
                    setIsModalOpen(false);
                    setEditingCoupon(null);
                  }}
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="admin-btn admin-btn-primary"
                  disabled={saving}
                >
                  <Icon name="check" size={16} />
                  <span>
                    {saving
                      ? (editingCoupon ? 'Updating...' : 'Creating...')
                      : (editingCoupon ? 'Update Coupon' : 'Save Coupon')}
                  </span>
                </button>
              </div>
            </form>
          </Modal>
        </div>
      </div>
    </div>
  );
}

