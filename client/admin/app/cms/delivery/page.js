'use client';

import React, { useState, useEffect } from 'react';
import { Sidebar } from '../../../components/Sidebar';
import { Topbar } from '../../../components/Topbar';
import { Icon } from '../../../components/Icons';
import { getAdminDeliverySettings, updateAdminDeliverySettings } from '../../../lib/api';

function parseBoolFlag(val, fallback = true) {
  if (val === undefined || val === null) return fallback;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val !== 0;
  const s = String(val).trim().toLowerCase();
  if (s === 'false' || s === '0' || s === 'no' || s === '') return false;
  if (s === 'true' || s === '1' || s === 'yes') return true;
  return Boolean(val);
}

export default function AdminDeliverySettingsPage() {
  const [settings, setSettings] = useState({
    free_delivery_threshold: 499,
    standard_shipping_fee: 49,
    estimated_delivery_days: '2-4 business days',
    cod_enabled: true,
    return_window_days: 30
  });
  const [saving, setSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState('');

  useEffect(() => {
    getAdminDeliverySettings()
      .then(data => {
        if (data) {
          const rawCod = data.cod_enabled !== undefined ? data.cod_enabled : data.cod_available;
          const rawThreshold = data.free_delivery_threshold !== undefined
            ? data.free_delivery_threshold
            : data.free_shipping_threshold;
          setSettings({
            free_delivery_threshold: Number(rawThreshold ?? 499),
            standard_shipping_fee: Number(data.standard_shipping_fee ?? 49),
            estimated_delivery_days: data.estimated_delivery_days || '2-4 business days',
            cod_enabled: parseBoolFlag(rawCod, true),
            return_window_days: Number(data.return_window_days ?? 30)
          });
        }
      })
      .catch(() => {});
  }, []);

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setSaveMessage('');
    try {
      await updateAdminDeliverySettings({
        free_delivery_threshold: Number(settings.free_delivery_threshold),
        standard_shipping_fee: Number(settings.standard_shipping_fee),
        estimated_delivery_days: settings.estimated_delivery_days,
        return_window_days: Number(settings.return_window_days),
        cod_enabled: settings.cod_enabled ? 1 : 0,
        cod_available: settings.cod_enabled ? 1 : 0
      });
      setSaveMessage('Delivery rules and shipping rates updated successfully!');
      setTimeout(() => setSaveMessage(''), 4000);
    } catch (err) {
      alert(err.message || 'Error saving delivery settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="admin-layout">
      <Sidebar />
      <div className="admin-main">
        <Topbar title="Delivery Rules & Logistics Engine" />

        <div className="admin-content" style={{ maxWidth: '840px' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: '24px', flexWrap: 'wrap', gap: '16px' }}>
            <div>
              <h1 style={{ fontSize: '24px', fontWeight: 700, color: 'var(--ink)' }}>Delivery & Shipping Rules</h1>
              <p style={{ color: 'var(--muted)', fontSize: '13px', marginTop: '4px' }}>
                Control live shipping fees, free shipping progress bar trigger, SLAs, and COD payment availability.
              </p>
            </div>
            {saveMessage && (
              <div style={{ background: '#ecfdf5', color: '#065f46', padding: '8px 16px', borderRadius: '8px', fontSize: '13px', fontWeight: 600 }}>
                ✓ {saveMessage}
              </div>
            )}
          </div>

          <form onSubmit={handleSubmit} className="stat-card">
            {/* Free Shipping Configuration */}
            <div style={{ paddingBottom: '20px', borderBottom: '1px solid var(--line)', marginBottom: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                <span style={{ padding: '6px', borderRadius: '6px', background: 'rgba(8, 166, 83, 0.1)', color: 'var(--brand-green)' }}>
                  <Icon name="delivery" size={18} />
                </span>
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>Free Delivery Threshold</h3>
              </div>
              <p style={{ fontSize: '13px', color: 'var(--muted)', marginBottom: '16px' }}>
                Storefront cart drawer and checkout dynamically compute free shipping from this minimum cart value.
              </p>
              <div className="form-group" style={{ maxWidth: '320px' }}>
                <label className="form-label">Free Shipping Minimum Cart Value (₹)</label>
                <div style={{ display: 'flex', alignItems: 'center', gap: '8px' }}>
                  <span style={{ fontWeight: 700, color: 'var(--ink)', fontSize: '16px' }}>₹</span>
                  <input
                    type="number"
                    min="0"
                    step="1"
                    className="form-control"
                    value={settings.free_delivery_threshold}
                    onChange={(e) => setSettings({ ...settings, free_delivery_threshold: e.target.value })}
                    required
                  />
                </div>
              </div>
            </div>

            {/* Flat Standard Shipping Rate */}
            <div style={{ paddingBottom: '20px', borderBottom: '1px solid var(--line)', marginBottom: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                <span style={{ padding: '6px', borderRadius: '6px', background: 'rgba(237, 28, 42, 0.1)', color: 'var(--brand-red)' }}>
                  <Icon name="tag" size={18} />
                </span>
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>Standard Shipping Fee</h3>
              </div>
              <div className="form-group" style={{ maxWidth: '320px' }}>
                <label className="form-label">Standard Shipping Fee (₹)</label>
                <input
                  type="number"
                  min="0"
                  step="1"
                  className="form-control"
                  value={settings.standard_shipping_fee}
                  onChange={(e) => setSettings({ ...settings, standard_shipping_fee: e.target.value })}
                  required
                />
                <small style={{ color: 'var(--muted)', fontSize: '11px' }}>Applied if order subtotal is below free shipping minimum cart value</small>
              </div>
            </div>

            {/* Delivery SLAs & Payment Policies */}
            <div style={{ paddingBottom: '20px', borderBottom: '1px solid var(--line)', marginBottom: '24px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '10px', marginBottom: '14px' }}>
                <span style={{ padding: '6px', borderRadius: '6px', background: 'rgba(59, 130, 246, 0.1)', color: '#3b82f6' }}>
                  <Icon name="shieldCheck" size={18} />
                </span>
                <h3 style={{ fontSize: '16px', fontWeight: 700, color: 'var(--ink)' }}>Service Level Agreement (SLA) & Policies</h3>
              </div>
              <div className="form-row">
                <div className="form-group">
                  <label className="form-label">Estimated Delivery SLA Text</label>
                  <input
                    type="text"
                    className="form-control"
                    placeholder="e.g. 2-4 business days"
                    value={settings.estimated_delivery_days}
                    onChange={(e) => setSettings({ ...settings, estimated_delivery_days: e.target.value })}
                    required
                  />
                </div>
                <div className="form-group">
                  <label className="form-label">Exchange / Return Window (Days)</label>
                  <input
                    type="number"
                    min="0"
                    className="form-control"
                    value={settings.return_window_days}
                    onChange={(e) => setSettings({ ...settings, return_window_days: e.target.value })}
                    required
                  />
                </div>
              </div>

              {/* Cash On Delivery Toggle */}
              <div style={{ marginTop: '16px', padding: '16px', background: '#fafbfc', borderRadius: '8px', border: '1px solid var(--line)' }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: '12px', cursor: 'pointer' }}>
                  <input
                    type="checkbox"
                    checked={settings.cod_enabled}
                    onChange={(e) => setSettings({ ...settings, cod_enabled: e.target.checked })}
                    style={{ width: '20px', height: '20px', accentColor: 'var(--brand-green)' }}
                  />
                  <div>
                    <span style={{ fontWeight: 600, fontSize: '14px', color: 'var(--ink)' }}>Allow Cash On Delivery (COD)</span>
                    <p style={{ margin: 0, fontSize: '12px', color: 'var(--muted)', marginTop: '2px' }}>
                      When enabled, customers can select Cash on Delivery at checkout across serviceable pin codes.
                    </p>
                  </div>
                </label>
              </div>
            </div>

            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '12px' }}>
              <button
                type="submit"
                className="admin-btn admin-btn-primary"
                disabled={saving}
                style={{ padding: '10px 24px', fontSize: '14px' }}
              >
                <Icon name="check" size={16} />
                <span>{saving ? 'Saving Settings...' : 'Save Delivery Rules'}</span>
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
}

