'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  useLabelSettings,
  hasExplicitPrintMethodPreference,
  getLabelSettings,
  persistLabelSettings,
  LABEL_SETTINGS_DEFAULTS
} from '../lib/labelSettings';
import { printBarcodeLabels, calibrateJewellerySensor } from '../lib/barcodeLabel';
import { getJewelleryFields, JEWELLERY } from '../lib/jewelleryLabel';
import { JewelleryStickerPreview } from './JewelleryStickerPreview';
import {
  getAdminApiBase,
  getCloudPrintStatus,
  rotateCloudPrintAgentKey
} from '../lib/api';

const SAMPLE_ITEM = {
  barcode: '00041234',
  product_name: 'NP TEST TAG',
  purchase_rate_alias: 'HB2281102',
  mrp: 349
};

function formatStep(step) {
  if (!step) return '0mm';
  return `${step > 0 ? '+' : ''}${step}mm`;
}

function ModePill({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '4px 10px',
        borderRadius: '5px',
        border: active ? '1.5px solid #b45309' : '1px solid #cbd5e1',
        background: active ? '#b45309' : '#fff',
        color: active ? '#fff' : '#334155',
        fontWeight: 800,
        fontSize: '11px',
        cursor: 'pointer'
      }}
    >
      {children}
    </button>
  );
}

function StepControl({ label, value, min, max, step = 0.5, suffix = 'mm', onChange }) {
  const clampVal = (v) => Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;
  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #fde68a',
        borderRadius: '6px',
        padding: '6px 8px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px'
      }}
    >
      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#78350f' }}>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: '4px' }}>
        <button
          type="button"
          onClick={() => onChange(clampVal(Number(value || 0) - step))}
          style={{
            width: '24px',
            height: '26px',
            borderRadius: '4px',
            border: '1px solid #cbd5e1',
            background: '#f8fafc',
            fontWeight: 900,
            cursor: 'pointer',
            color: '#0f172a'
          }}
        >
          −
        </button>
        <input
          type="number"
          min={min}
          max={max}
          step={step}
          value={value}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) onChange(clampVal(v));
          }}
          style={{
            width: '54px',
            height: '26px',
            textAlign: 'center',
            borderRadius: '4px',
            border: '1px solid #cbd5e1',
            fontWeight: 800,
            fontSize: '11.5px',
            color: '#0f172a'
          }}
        />
        <button
          type="button"
          onClick={() => onChange(clampVal(Number(value || 0) + step))}
          style={{
            width: '24px',
            height: '26px',
            borderRadius: '4px',
            border: '1px solid #cbd5e1',
            background: '#f8fafc',
            fontWeight: 900,
            cursor: 'pointer',
            color: '#0f172a'
          }}
        >
          +
        </button>
        <span style={{ fontSize: '10px', fontWeight: 700, color: '#64748b' }}>{suffix}</span>
      </div>
    </div>
  );
}

/**
 * Clean alignment + print panel for the 80x12mm jewellery tag
 * (50x12mm printable body + 30mm tail). Shared by Barcodes, Products and Vendors.
 */
export function JewelleryLabelControls({ style, previewItem = null, previewItems = null, showPreview = true }) {
  const [settings, updateSettings] = useLabelSettings();
  const savedGap = settings.gapMm !== undefined && settings.gapMm !== null ? Number(settings.gapMm) : LABEL_SETTINGS_DEFAULTS.gapMm;
  const savedDriverX = settings.driverOffsetX !== undefined && settings.driverOffsetX !== null ? Number(settings.driverOffsetX) : LABEL_SETTINGS_DEFAULTS.driverOffsetX;
  const savedRollMode = settings.rollFeedMode || LABEL_SETTINGS_DEFAULTS.rollFeedMode;
  const savedPitchMode = settings.tsplPitchMode || LABEL_SETTINGS_DEFAULTS.tsplPitchMode;

  const [draft, setDraft] = useState(() => ({
    offsetX: Number(settings.offsetX || 0),
    offsetY: Number(settings.offsetY || 0),
    topMarginMm: settings.topMarginMm !== undefined ? Number(settings.topMarginMm) : LABEL_SETTINGS_DEFAULTS.topMarginMm,
    gapMm: savedGap,
    driverOffsetX: savedDriverX,
    jewelBarWidthReduction: settings.jewelBarWidthReduction !== undefined ? Number(settings.jewelBarWidthReduction) : LABEL_SETTINGS_DEFAULTS.jewelBarWidthReduction,
    rollFeedMode: savedRollMode,
    tsplPitchMode: savedPitchMode
  }));
  const [savingPreview, setSavingPreview] = useState(false);
  const [calibrating, setCalibrating] = useState(false);
  const [saveBadge, setSaveBadge] = useState('');
  const [agentStatus, setAgentStatus] = useState('idle');
  const [cloudStatus, setCloudStatus] = useState({ loading: false, online: false, machineName: '', agentKey: '' });
  const [showCloudSetup, setShowCloudSetup] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [printToast, setPrintToast] = useState(null);

  useEffect(() => {
    setDraft({
      offsetX: Number(settings.offsetX || 0),
      offsetY: Number(settings.offsetY || 0),
      topMarginMm: settings.topMarginMm !== undefined ? Number(settings.topMarginMm) : LABEL_SETTINGS_DEFAULTS.topMarginMm,
      gapMm: savedGap,
      driverOffsetX: savedDriverX,
      jewelBarWidthReduction: settings.jewelBarWidthReduction !== undefined ? Number(settings.jewelBarWidthReduction) : LABEL_SETTINGS_DEFAULTS.jewelBarWidthReduction,
      rollFeedMode: savedRollMode,
      tsplPitchMode: savedPitchMode
    });
  }, [settings.offsetX, settings.offsetY, settings.topMarginMm, savedGap, savedDriverX, settings.jewelBarWidthReduction, savedRollMode, savedPitchMode]);

  const isDirty =
    draft.offsetX !== Number(settings.offsetX || 0) ||
    draft.offsetY !== Number(settings.offsetY || 0) ||
    draft.topMarginMm !== Number(settings.topMarginMm ?? LABEL_SETTINGS_DEFAULTS.topMarginMm) ||
    draft.gapMm !== savedGap ||
    draft.driverOffsetX !== savedDriverX ||
    draft.jewelBarWidthReduction !== Number(settings.jewelBarWidthReduction ?? LABEL_SETTINGS_DEFAULTS.jewelBarWidthReduction) ||
    draft.rollFeedMode !== savedRollMode ||
    draft.tsplPitchMode !== savedPitchMode;

  const mergedPreviewSettings = { ...settings, ...draft };

  const printMethod = settings.printMethod || 'browser';
  const agentPrintUrl = settings.tscAgentUrl || 'http://127.0.0.1:9876/print-tag';
  const agentHealthUrl = agentPrintUrl.replace(/\/print-tag\/?$/, '/health');

  const checkCloudHealth = useCallback(async () => {
    setCloudStatus((prev) => ({ ...prev, loading: true }));
    try {
      const res = await getCloudPrintStatus('shop-te244');
      const data = res?.agent ? res : (res?.data || {});
      const ag = data.agent || {};
      const next = {
        loading: false,
        online: Boolean(ag.online),
        machineName: ag.machineName || '',
        agentKey: data.agentKey || ''
      };
      setCloudStatus(next);
      return next;
    } catch {
      const next = { loading: false, online: false, machineName: '', agentKey: '' };
      setCloudStatus(next);
      return next;
    }
  }, []);

  const checkAgentHealth = useCallback(async (autoEnableIfUnset = false, { skipLocalProbe = false } = {}) => {
    let localOnline = false;
    if (!skipLocalProbe) {
      setAgentStatus('checking');
      try {
        const res = await fetch(agentHealthUrl, {
          method: 'GET',
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(1800) : undefined
        });
        const data = await res.json().catch(() => ({}));
        if (res.ok && data?.ok) {
          localOnline = true;
          setAgentStatus('online');
        } else {
          setAgentStatus('offline');
        }
      } catch {
        setAgentStatus('offline');
      }
    }

    const cloud = await checkCloudHealth();
    if (autoEnableIfUnset && !hasExplicitPrintMethodPreference()) {
      if (localOnline) {
        updateSettings({ printMethod: 'te244_usb', _printMethodAuto: true });
      } else if (cloud?.online) {
        updateSettings({ printMethod: 'cloud_queue', _printMethodAuto: true });
      } else if (getLabelSettings().printMethod !== 'browser') {
        updateSettings({ printMethod: 'browser', _printMethodAuto: true });
      }
    }
  }, [agentHealthUrl, checkCloudHealth, updateSettings]);

  useEffect(() => {
    const currentMethod = getLabelSettings().printMethod;
    const hasExplicit = hasExplicitPrintMethodPreference();
    const skipLocal = hasExplicit && currentMethod !== 'te244_usb';
    checkAgentHealth(true, { skipLocalProbe: skipLocal });
  }, [checkAgentHealth]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPrinted = (e) => {
      const detail = e?.detail || {};
      if (detail.ok) {
        setPrintToast({
          ok: true,
          text: detail.mode === 'cloud_queue'
            ? `✓ Sent ${detail.totalLabels || 1} label(s) to Shop PC (Job #${detail.jobId})`
            : `✓ Sent ${detail.totalLabels || 1} label(s) to TE244 USB`
        });
      } else if (detail.error) {
        setPrintToast({ ok: false, text: detail.error });
      }
      setTimeout(() => setPrintToast(null), 5000);
    };
    window.addEventListener('npgrand:tspl-printed', onPrinted);
    return () => window.removeEventListener('npgrand:tspl-printed', onPrinted);
  }, []);

  const validList = Array.isArray(previewItems)
    ? previewItems.filter((it) => it && (it.barcode || it.code || it.sku)).slice(0, 5)
    : [];
  const activePreviewItem = validList[0]
    || (previewItem && (previewItem.barcode || previewItem.code || previewItem.sku) ? previewItem : SAMPLE_ITEM);
  const activePreviewItems = validList.length > 0 ? validList : [activePreviewItem];
  const previewFields = getJewelleryFields(activePreviewItem);

  const handleTestPrint = () => {
    printBarcodeLabels(activePreviewItem, 1, {
      stickerType: 'jewellery_80x12',
      printMethod,
      sourcePage: 'test',
      jewelOffsetX: draft.offsetX,
      jewelOffsetY: draft.offsetY,
      jewelTopMarginMm: draft.topMarginMm,
      jewelGapMm: draft.gapMm,
      jewelDriverOffsetX: draft.driverOffsetX,
      jewelBarWidthReduction: draft.jewelBarWidthReduction,
      jewelRollFeedMode: draft.rollFeedMode,
      jewelTsplPitchMode: draft.tsplPitchMode
    });
  };

  const handleSavePreview = async () => {
    setSavingPreview(true);
    try {
      const res = await persistLabelSettings({
        offsetX: draft.offsetX,
        offsetY: draft.offsetY,
        topMarginMm: draft.topMarginMm,
        gapMm: draft.gapMm,
        driverOffsetX: draft.driverOffsetX,
        jewelBarWidthReduction: draft.jewelBarWidthReduction,
        rollFeedMode: draft.rollFeedMode,
        rollFeedModeV2: true,
        tsplPitchMode: draft.tsplPitchMode,
        printMethod
      });
      setSaveBadge(res?.syncedToServer ? '✓ Saved for Print' : '✓ Saved locally');
      setTimeout(() => setSaveBadge(''), 3000);
    } finally {
      setSavingPreview(false);
    }
  };

  const handleResetAlignment = async () => {
    const defaults = {
      topMarginMm: LABEL_SETTINGS_DEFAULTS.topMarginMm,
      offsetX: LABEL_SETTINGS_DEFAULTS.offsetX,
      offsetY: LABEL_SETTINGS_DEFAULTS.offsetY,
      gapMm: LABEL_SETTINGS_DEFAULTS.gapMm,
      driverOffsetX: LABEL_SETTINGS_DEFAULTS.driverOffsetX,
      jewelBarWidthReduction: LABEL_SETTINGS_DEFAULTS.jewelBarWidthReduction,
      rollFeedMode: LABEL_SETTINGS_DEFAULTS.rollFeedMode,
      rollFeedModeV2: true,
      tsplPitchMode: LABEL_SETTINGS_DEFAULTS.tsplPitchMode
    };
    setDraft(defaults);
    await persistLabelSettings(defaults);
    setSaveBadge('✓ Reset & Saved');
    setTimeout(() => setSaveBadge(''), 2500);
  };

  const handleCalibrateSensor = async () => {
    setCalibrating(true);
    try {
      await calibrateJewellerySensor({ printMethod });
    } finally {
      setCalibrating(false);
    }
  };

  const cloudSetupCommand = `node print-agent.js --cloud=${getAdminApiBase()} --key=${cloudStatus.agentKey || '<AGENT_KEY>'} --save`;

  const handleCopySetupCommand = async () => {
    try {
      await navigator.clipboard.writeText(cloudSetupCommand);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 2500);
    } catch {}
  };

  const handleRotateKey = async () => {
    if (!window.confirm('Rotate Shop Agent Key? The shop billing PC will need the updated setup command to reconnect.')) {
      return;
    }
    try {
      const res = await rotateCloudPrintAgentKey('shop-te244');
      const data = res?.agentKey ? res : (res?.data || {});
      if (data?.agentKey) {
        setCloudStatus((prev) => ({ ...prev, agentKey: data.agentKey, online: false }));
      }
    } catch {}
  };

  const effectiveTopMm = Number(draft.topMarginMm ?? JEWELLERY.defaultTopMarginMm) + Number(draft.offsetY || 0);
  const previewAligned = Math.abs(Number(draft.offsetX || 0)) <= 2.5 && effectiveTopMm >= 0.3 && effectiveTopMm <= 3.2;

  return (
    <div
      style={{
        background: '#fffbeb',
        border: '1px solid #fde68a',
        borderRadius: '8px',
        padding: '10px 12px',
        fontSize: '11.5px',
        color: '#92400e',
        ...style
      }}
    >
      <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
        {/* Left: Clean Print & Alignment Controls */}
        <div style={{ flex: '1 1 360px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontWeight: 800, color: '#78350f' }}>
              Jewellery Tag ({JEWELLERY.bodyWidthMm}×{JEWELLERY.heightMm}mm body · {JEWELLERY.tailMm}mm tail)
            </span>
            <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#fef3c7', padding: '2px 7px', borderRadius: '4px' }}>
              X {formatStep(draft.offsetX)} · Y {formatStep(draft.offsetY)} · Gap {draft.gapMm}mm
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', fontWeight: 800 }}>Print via:</span>
            <ModePill active={printMethod === 'browser'} onClick={() => updateSettings({ printMethod: 'browser' })}>
              Browser Print
            </ModePill>
            <ModePill
              active={printMethod === 'te244_usb'}
              onClick={() => {
                updateSettings({ printMethod: 'te244_usb' });
                checkAgentHealth(false, { skipLocalProbe: false });
              }}
            >
              USB (TE244)
            </ModePill>
            <ModePill
              active={printMethod === 'cloud_queue'}
              onClick={() => {
                updateSettings({ printMethod: 'cloud_queue' });
                checkCloudHealth();
              }}
            >
              Cloud Shop PC
            </ModePill>

            {printMethod === 'te244_usb' && (
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '999px',
                  background: agentStatus === 'online' ? '#dcfce7' : '#fee2e2',
                  color: agentStatus === 'online' ? '#166534' : '#b91c1c'
                }}
              >
                {agentStatus === 'online' ? '● Online' : agentStatus === 'offline' ? '● Offline' : '● Checking'}
              </span>
            )}
            {printMethod === 'cloud_queue' && (
              <>
                <span
                  style={{
                    fontSize: '10px',
                    fontWeight: 800,
                    padding: '2px 7px',
                    borderRadius: '999px',
                    background: cloudStatus.online ? '#dcfce7' : '#fee2e2',
                    color: cloudStatus.online ? '#166534' : '#b91c1c'
                  }}
                >
                  {cloudStatus.online ? `● ${cloudStatus.machineName || 'Shop PC Online'}` : cloudStatus.loading ? '● Checking...' : '● Shop PC Offline'}
                </span>
                <button
                  type="button"
                  onClick={() => setShowCloudSetup((s) => !s)}
                  style={{
                    background: 'transparent',
                    border: 'none',
                    color: '#1d4ed8',
                    fontSize: '10.5px',
                    fontWeight: 800,
                    cursor: 'pointer',
                    textDecoration: 'underline',
                    padding: '0 2px'
                  }}
                >
                  {showCloudSetup ? 'Hide setup' : 'Setup'}
                </button>
              </>
            )}
          </div>

          {printToast && (
            <div
              style={{
                padding: '5px 9px',
                borderRadius: '5px',
                fontSize: '11px',
                fontWeight: 700,
                background: printToast.ok ? '#ecfdf5' : '#fef2f2',
                color: printToast.ok ? '#065f46' : '#b91c1c',
                border: `1px solid ${printToast.ok ? '#a7f3d0' : '#fecaca'}`
              }}
            >
              {printToast.text}
            </div>
          )}

          {/* Clean X, Y, and Sticker-to-Sticker Gap Controls */}
          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <StepControl
              label="X Align (Left/Right)"
              value={draft.offsetX}
              min={-20}
              max={20}
              onChange={(val) => setDraft((prev) => ({ ...prev, offsetX: val }))}
            />
            <StepControl
              label="Y Align (Up/Down)"
              value={draft.offsetY}
              min={-6}
              max={13}
              onChange={(val) => setDraft((prev) => ({ ...prev, offsetY: val }))}
            />
            <StepControl
              label="Sticker Gap"
              value={draft.gapMm}
              min={-6}
              max={6}
              onChange={(val) => setDraft((prev) => ({ ...prev, gapMm: val }))}
            />
            {printMethod === 'browser' && (
              <StepControl
                label="Browser X Origin"
                value={draft.driverOffsetX}
                min={-20}
                max={25}
                onChange={(val) => setDraft((prev) => ({ ...prev, driverOffsetX: val }))}
              />
            )}
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '10.5px', fontWeight: 800 }}>Barcode Ink Weight:</span>
            <ModePill
              active={Math.abs((draft.jewelBarWidthReduction ?? 0.16) - 0.24) < 0.02}
              onClick={() => setDraft((prev) => ({ ...prev, jewelBarWidthReduction: 0.24 }))}
            >
              Extra Crisp
            </ModePill>
            <ModePill
              active={Math.abs((draft.jewelBarWidthReduction ?? 0.16) - 0.16) < 0.02}
              onClick={() => setDraft((prev) => ({ ...prev, jewelBarWidthReduction: 0.16 }))}
            >
              Crisp (Recommended)
            </ModePill>
            <ModePill
              active={Math.abs((draft.jewelBarWidthReduction ?? 0.16) - 0.08) < 0.02}
              onClick={() => setDraft((prev) => ({ ...prev, jewelBarWidthReduction: 0.08 }))}
            >
              Medium
            </ModePill>
            <ModePill
              active={(draft.jewelBarWidthReduction ?? 0.16) === 0}
              onClick={() => setDraft((prev) => ({ ...prev, jewelBarWidthReduction: 0 }))}
            >
              Full
            </ModePill>
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '10.5px', fontWeight: 800 }}>Feed mode:</span>
            {printMethod === 'browser' ? (
              <>
                <ModePill
                  active={draft.rollFeedMode !== 'strip'}
                  onClick={() => setDraft((prev) => ({ ...prev, rollFeedMode: 'per_label' }))}
                >
                  Page by Page (80×12mm)
                </ModePill>
                <ModePill
                  active={draft.rollFeedMode === 'strip'}
                  onClick={() => setDraft((prev) => ({ ...prev, rollFeedMode: 'strip' }))}
                >
                  Single-Shot Strip
                </ModePill>
              </>
            ) : (
              <>
                <ModePill
                  active={draft.tsplPitchMode === 'gap'}
                  onClick={() => setDraft((prev) => ({ ...prev, tsplPitchMode: 'gap' }))}
                >
                  Gap Sensor
                </ModePill>
                <ModePill
                  active={draft.tsplPitchMode === 'continuous'}
                  onClick={() => setDraft((prev) => ({ ...prev, tsplPitchMode: 'continuous' }))}
                >
                  Exact Pitch
                </ModePill>
                <button
                  type="button"
                  onClick={handleCalibrateSensor}
                  disabled={calibrating}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '5px',
                    border: '1px solid #b45309',
                    background: '#fff',
                    color: '#b45309',
                    fontWeight: 800,
                    fontSize: '10.5px',
                    cursor: calibrating ? 'wait' : 'pointer'
                  }}
                >
                  {calibrating ? 'Calibrating...' : 'Calibrate Sensor'}
                </button>
              </>
            )}
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleSavePreview}
              disabled={savingPreview}
              style={{
                padding: '5px 12px',
                borderRadius: '5px',
                border: isDirty ? '1.5px solid #b45309' : '1px solid #cbd5e1',
                background: isDirty ? '#b45309' : '#065935',
                color: '#fff',
                fontWeight: 800,
                fontSize: '11px',
                cursor: savingPreview ? 'wait' : 'pointer'
              }}
            >
              {savingPreview ? 'Saving...' : isDirty ? 'Save Preview' : '✓ Preview Saved'}
            </button>
            <button
              type="button"
              onClick={handleTestPrint}
              style={{
                padding: '5px 12px',
                borderRadius: '5px',
                border: '1px solid #065935',
                background: '#ffffff',
                color: '#065935',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Test Print 1 Tag
            </button>
            <button
              type="button"
              onClick={handleResetAlignment}
              style={{
                padding: '5px 10px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#475569',
                fontWeight: 700,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Reset
            </button>
            {isDirty && !saveBadge && (
              <span style={{ fontSize: '10px', fontWeight: 800, color: '#b45309' }}>
                Click Save Preview to apply to print
              </span>
            )}
            {saveBadge && (
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#065935' }}>
                {saveBadge}
              </span>
            )}
          </div>

          {printMethod === 'cloud_queue' && showCloudSetup && (
            <div
              style={{
                padding: '8px 10px',
                borderRadius: '6px',
                background: '#fff',
                border: '1px solid #bfdbfe',
                color: '#1e3a8a',
                fontSize: '11px'
              }}
            >
              <div style={{ fontWeight: 800, marginBottom: '4px' }}>
                Shop PC Setup Command (run inside print-agent):
              </div>
              <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
                <code
                  style={{
                    flex: 1,
                    minWidth: '200px',
                    background: '#0f172a',
                    color: '#f8fafc',
                    padding: '5px 8px',
                    borderRadius: '4px',
                    fontSize: '10px',
                    wordBreak: 'break-all'
                  }}
                >
                  {cloudSetupCommand}
                </code>
                <button
                  type="button"
                  onClick={handleCopySetupCommand}
                  style={{
                    padding: '4px 9px',
                    borderRadius: '4px',
                    border: 'none',
                    background: '#1d4ed8',
                    color: '#fff',
                    fontWeight: 800,
                    fontSize: '10.5px',
                    cursor: 'pointer'
                  }}
                >
                  {copiedCmd ? '✓ Copied' : 'Copy'}
                </button>
                <button
                  type="button"
                  onClick={handleRotateKey}
                  style={{
                    padding: '4px 8px',
                    borderRadius: '4px',
                    border: '1px solid #cbd5e1',
                    background: '#fff',
                    color: '#475569',
                    fontWeight: 700,
                    fontSize: '10.5px',
                    cursor: 'pointer'
                  }}
                >
                  Rotate Key
                </button>
              </div>
            </div>
          )}
        </div>

        {/* Right: Physical Roll Preview (Exact Print Size + Gap) */}
        {showPreview && (
          <div
            style={{
              flex: '0 1 355px',
              minWidth: '270px',
              background: '#ffffff',
              border: '1px solid #fde68a',
              borderRadius: '8px',
              padding: '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: '7px',
              justifyContent: 'center'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '6px', flexWrap: 'wrap' }}>
              <span style={{ fontSize: '10.5px', fontWeight: 900, color: '#0f172a', letterSpacing: '0.02em' }}>
                PHYSICAL ROLL PREVIEW
              </span>
              <span
                style={{
                  fontSize: '10px',
                  fontWeight: 800,
                  padding: '2px 7px',
                  borderRadius: '999px',
                  background: previewAligned ? '#dcfce7' : '#fef3c7',
                  color: previewAligned ? '#166534' : '#92400e',
                  border: `1px solid ${previewAligned ? '#86efac' : '#f59e0b'}`
                }}
              >
                {previewAligned ? '✓ Fits 50×12mm body' : '⚠ Near sticker edge'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <JewelleryStickerPreview
                item={activePreviewItem}
                items={activePreviewItems}
                previewCount={5}
                settingsOverride={mergedPreviewSettings}
                zoom={0.92}
                showRollContext
              />
            </div>

            <div style={{ fontSize: '10.5px', color: '#475569', lineHeight: 1.35, borderTop: '1px dashed #e2e8f0', paddingTop: '5px' }}>
              <div style={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {activePreviewItems.length > 1
                  ? `Previewing ${activePreviewItems.length} tags (${previewFields.barcode}…)`
                  : `${previewFields.barcode} · MRP ₹${previewFields.mrp || '—'}${previewFields.productName ? ` · ${previewFields.productName}` : ''}`}
              </div>
              <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
                Up to 5 tags · Body 50×12mm · Tail 30mm · Gap {draft.gapMm}mm
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default JewelleryLabelControls;
