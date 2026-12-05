'use client';

import React, { useCallback, useEffect, useState } from 'react';
import {
  useLabelSettings,
  hasExplicitPrintMethodPreference,
  getLabelSettings
} from '../lib/labelSettings';
import {
  printJewelleryCalibration,
  printBarcodeLabels,
  downloadTsplPrnFile
} from '../lib/barcodeLabel';
import { buildTE244JewelleryTSPL } from '../lib/tsplLabel';
import {
  getAdminApiBase,
  getCloudPrintStatus,
  rotateCloudPrintAgentKey
} from '../lib/api';

const OFFSET_Y_STEPS = [-5, -3, -1, 0, 0.5, 1, 2, 3, 5];
const OFFSET_X_STEPS = [-5, -3, -1.5, 0, 1.5, 3, 5];
const TAG_WIDTH_OPTIONS = [
  { widthMm: 48, label: '48×12mm (Safe Fit)' },
  { widthMm: 50, label: '50×12mm (Standard)' },
  { widthMm: 52, label: '52×12mm (Wide)' },
  { widthMm: 80, label: '80×12mm (Full Roll: 50mm + Tail)' }
];

function formatStep(step) {
  if (step === 0) return '0mm';
  return `${step > 0 ? '+' : ''}${step}mm`;
}

function StepButton({ active, onClick, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      style={{
        padding: '3px 9px',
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

/**
 * Shared 50×12mm jewellery tag calibration panel.
 * Used by Barcodes, Products and Vendors so every print entry point shares
 * the same pitch / offset settings.
 */
export function JewelleryLabelControls({ style, showCalibration = true }) {
  const [settings, updateSettings] = useLabelSettings();
  const [agentStatus, setAgentStatus] = useState('idle'); // 'idle' | 'checking' | 'online' | 'offline'
  const [agentDetail, setAgentDetail] = useState('');
  const [cloudStatus, setCloudStatus] = useState({
    loading: false,
    online: false,
    machineName: '',
    printerShare: '',
    agentKey: '',
    pendingCount: 0,
    secondsSinceSeen: null
  });
  const [showCloudSetup, setShowCloudSetup] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [printToast, setPrintToast] = useState(null);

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
        printerShare: ag.printerShare || '\\\\localhost\\TSC_TE244',
        agentKey: data.agentKey || '',
        pendingCount: Number(data.pendingCount || 0),
        secondsSinceSeen: ag.secondsSinceSeen ?? null
      };
      setCloudStatus(next);
      return next;
    } catch {
      const next = {
        loading: false,
        online: false,
        machineName: '',
        printerShare: '',
        agentKey: '',
        pendingCount: 0,
        secondsSinceSeen: null
      };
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
          setAgentDetail(data.printerShare || '\\\\localhost\\TSC_TE244');
        } else {
          setAgentStatus('offline');
          setAgentDetail('');
        }
      } catch {
        setAgentStatus('offline');
        setAgentDetail('');
      }
    }

    const cloud = await checkCloudHealth();
    if (autoEnableIfUnset && !hasExplicitPrintMethodPreference()) {
      if (localOnline) {
        updateSettings({ printMethod: 'te244_usb' });
      } else if (cloud?.online) {
        updateSettings({ printMethod: 'cloud_queue' });
      }
    }
  }, [agentHealthUrl, checkCloudHealth, updateSettings]);

  useEffect(() => {
    const currentMethod = getLabelSettings().printMethod;
    const hasExplicit = hasExplicitPrintMethodPreference();
    // Avoid spurious ERR_CONNECTION_REFUSED on 127.0.0.1:9876 when another device uses Cloud Shop PC or Browser Print
    const skipLocal = hasExplicit && currentMethod !== 'te244_usb';
    checkAgentHealth(true, { skipLocalProbe: skipLocal });
  }, [checkAgentHealth]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPrinted = (e) => {
      const detail = e?.detail || {};
      if (detail.ok) {
        if (detail.mode === 'cloud_queue') {
          const text = detail.status === 'printed'
            ? `✓ Shop PC printed ${detail.totalLabels || 1} label(s) (Job #${detail.jobId})`
            : `✓ Queued ${detail.totalLabels || 1} label(s) for Shop PC (Job #${detail.jobId})`;
          setPrintToast({ ok: true, text });
          checkCloudHealth();
        } else {
          setPrintToast({ ok: true, text: `✓ Sent ${detail.totalLabels || 1} label(s) to TSC TE244 USB` });
        }
      } else {
        setPrintToast({ ok: false, text: detail.error || 'Could not reach TSC TE244 Print Agent' });
      }
      setTimeout(() => setPrintToast(null), 5000);
    };
    window.addEventListener('npgrand:tspl-printed', onPrinted);
    return () => window.removeEventListener('npgrand:tspl-printed', onPrinted);
  }, [checkCloudHealth]);

  const handleDownloadSamplePrn = () => {
    const payload = buildTE244JewelleryTSPL(
      { barcode: '00041234', product_name: 'NP TEST TAG', purchase_rate_alias: 'HB2281102', mrp: 349 },
      1,
      { offsetX: settings.offsetX, offsetY: settings.offsetY }
    );
    downloadTsplPrnFile(payload.bytes, 'te244-sample-tag.prn');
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

  return (
    <div
      style={{
        background: '#fffbeb',
        border: '1px solid #fde68a',
        borderRadius: '7px',
        padding: '10px 12px',
        fontSize: '11.5px',
        color: '#92400e',
        ...style
      }}
    >
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
        <span>
          <strong>Tag calibration:</strong> left-aligned barcode | black center divider | MRP &amp; details.
        </span>
        <span style={{ fontSize: '11px', fontWeight: 800, background: '#fef3c7', padding: '2px 6px', borderRadius: '4px' }}>
          Size: {settings.tagWidthMm || 50}×12mm · X: {formatStep(settings.offsetX)} · Y: {formatStep(settings.offsetY)} · Pitch: {settings.pitchMm}mm
        </span>
      </div>

      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '7px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', fontWeight: 800 }}>Print mode:</span>
        <StepButton
          active={printMethod === 'browser'}
          onClick={() => updateSettings({ printMethod: 'browser' })}
        >
          Browser Print
        </StepButton>
        <StepButton
          active={printMethod === 'te244_usb'}
          onClick={() => {
            updateSettings({ printMethod: 'te244_usb' });
            checkAgentHealth(false, { skipLocalProbe: false });
          }}
        >
          This PC USB (127.0.0.1)
        </StepButton>
        <StepButton
          active={printMethod === 'cloud_queue'}
          onClick={() => {
            updateSettings({ printMethod: 'cloud_queue' });
            checkCloudHealth();
          }}
        >
          Cloud Shop PC (Any Device)
        </StepButton>
        {printMethod === 'te244_usb' && (
          <>
            <span
              style={{
                fontSize: '10.5px',
                fontWeight: 800,
                padding: '2px 8px',
                borderRadius: '999px',
                background: agentStatus === 'online' ? '#dcfce7' : agentStatus === 'offline' ? '#fee2e2' : '#fef3c7',
                color: agentStatus === 'online' ? '#166534' : agentStatus === 'offline' ? '#b91c1c' : '#92400e',
                border: `1px solid ${agentStatus === 'online' ? '#86efac' : agentStatus === 'offline' ? '#fca5a5' : '#fde68a'}`
              }}
            >
              {agentStatus === 'online'
                ? `● Agent Connected (${agentDetail})`
                : agentStatus === 'offline'
                  ? '● Local Agent Offline (127.0.0.1:9876)'
                  : '● Checking Agent...'}
            </span>
            {agentStatus === 'offline' && cloudStatus.online && (
              <button
                type="button"
                onClick={() => updateSettings({ printMethod: 'cloud_queue' })}
                style={{
                  padding: '2px 8px',
                  borderRadius: '999px',
                  border: '1px solid #16a34a',
                  background: '#f0fdf4',
                  color: '#15803d',
                  fontWeight: 800,
                  fontSize: '10.5px',
                  cursor: 'pointer'
                }}
              >
                Use Online Shop PC →
              </button>
            )}
          </>
        )}
        {printMethod === 'cloud_queue' && (
          <span
            style={{
              fontSize: '10.5px',
              fontWeight: 800,
              padding: '2px 8px',
              borderRadius: '999px',
              background: cloudStatus.online ? '#dcfce7' : cloudStatus.loading ? '#fef3c7' : '#fee2e2',
              color: cloudStatus.online ? '#166534' : cloudStatus.loading ? '#92400e' : '#b91c1c',
              border: `1px solid ${cloudStatus.online ? '#86efac' : cloudStatus.loading ? '#fde68a' : '#fca5a5'}`
            }}
          >
            {cloudStatus.online
              ? `● Shop PC Online (${cloudStatus.machineName || 'Billing PC'} · ${cloudStatus.printerShare})`
              : cloudStatus.loading
                ? '● Checking Shop PC...'
                : '● Shop PC Offline (pair print-agent with --cloud)'}
          </span>
        )}
      </div>

      {printToast && (
        <div
          style={{
            marginTop: '6px',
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

      {printMethod === 'browser' && (
        <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '7px', flexWrap: 'wrap' }}>
          <span style={{ fontSize: '11px', fontWeight: 800 }}>Tag width:</span>
          {TAG_WIDTH_OPTIONS.map((opt) => (
            <StepButton
              key={`w-${opt.widthMm}`}
              active={(settings.tagWidthMm || 50) === opt.widthMm}
              onClick={() => updateSettings({ tagWidthMm: opt.widthMm })}
            >
              {opt.label}
            </StepButton>
          ))}
        </div>
      )}

      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '7px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', fontWeight: 800 }}>Y nudge:</span>
        {OFFSET_Y_STEPS.map((step) => (
          <StepButton
            key={`y-${step}`}
            active={settings.offsetY === step}
            onClick={() => updateSettings({ offsetY: step })}
          >
            {formatStep(step)}
          </StepButton>
        ))}
      </div>

      <div style={{ display: 'flex', gap: '6px', alignItems: 'center', marginTop: '6px', flexWrap: 'wrap' }}>
        <span style={{ fontSize: '11px', fontWeight: 800 }}>X nudge:</span>
        {OFFSET_X_STEPS.map((step) => (
          <StepButton
            key={`x-${step}`}
            active={settings.offsetX === step}
            onClick={() => updateSettings({ offsetX: step })}
          >
            {formatStep(step)}
          </StepButton>
        ))}
        <input
          type="number"
          min="-20"
          max="20"
          step="0.5"
          value={settings.offsetX}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (Number.isFinite(v)) updateSettings({ offsetX: Math.max(-20, Math.min(20, v)) });
          }}
          style={{ width: '58px', padding: '2px 5px', borderRadius: '5px', border: '1px solid #cbd5e1', fontWeight: 800, fontSize: '11px' }}
          title="Custom horizontal X nudge in mm (-20 to +20)"
        />
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
        <label style={{ fontSize: '11.5px', fontWeight: 800, color: '#92400e' }}>Label pitch / feed (mm):</label>
        <input
          type="number"
          min="12"
          max="30"
          step="0.1"
          value={settings.pitchMm}
          onChange={(e) => {
            const v = Number(e.target.value);
            const next = Number.isFinite(v) ? Math.max(12, Math.min(30, v)) : 12.4;
            updateSettings({ pitchMm: next });
          }}
          style={{ width: '74px', padding: '3px 6px', borderRadius: '5px', border: '1px solid #cbd5e1', fontWeight: 800, fontSize: '12px' }}
        />
        <button
          type="button"
          onClick={() => updateSettings({ pitchMm: 12.4 })}
          style={{
            padding: '2px 8px',
            borderRadius: '5px',
            border: settings.pitchMm === 12.4 ? '1.5px solid #b45309' : '1px solid #cbd5e1',
            background: settings.pitchMm === 12.4 ? '#b45309' : '#fff',
            color: settings.pitchMm === 12.4 ? '#fff' : '#334155',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          12.4mm (Default)
        </button>
        <button
          type="button"
          onClick={() => updateSettings({ pitchMm: 14.5 })}
          style={{
            padding: '2px 8px',
            borderRadius: '5px',
            border: settings.pitchMm === 14.5 ? '1.5px solid #b45309' : '1px solid #cbd5e1',
            background: settings.pitchMm === 14.5 ? '#b45309' : '#fff',
            color: settings.pitchMm === 14.5 ? '#fff' : '#334155',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          14.5mm (2.5mm Gap Roll)
        </button>
        <button
          type="button"
          onClick={() => updateSettings({ pitchMm: 15.0 })}
          style={{
            padding: '2px 8px',
            borderRadius: '5px',
            border: settings.pitchMm === 15.0 ? '1.5px solid #b45309' : '1px solid #cbd5e1',
            background: settings.pitchMm === 15.0 ? '#b45309' : '#fff',
            color: settings.pitchMm === 15.0 ? '#fff' : '#334155',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          15.0mm (3mm Gap)
        </button>
        <button
          type="button"
          onClick={() => updateSettings({ pitchMm: 12.0 })}
          style={{
            padding: '2px 8px',
            borderRadius: '5px',
            border: settings.pitchMm === 12.0 ? '1.5px solid #b45309' : '1px solid #cbd5e1',
            background: settings.pitchMm === 12.0 ? '#b45309' : '#fff',
            color: settings.pitchMm === 12.0 ? '#fff' : '#334155',
            fontSize: '11px',
            fontWeight: 800,
            cursor: 'pointer'
          }}
        >
          12.0mm
        </button>
      </div>

      <div style={{ display: 'flex', alignItems: 'center', gap: '8px', marginTop: '8px', flexWrap: 'wrap' }}>
        {printMethod === 'te244_usb' || printMethod === 'cloud_queue' ? (
          <>
            <button
              type="button"
              onClick={() => (printMethod === 'cloud_queue' ? checkCloudHealth() : checkAgentHealth(false))}
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: '1px solid #b45309',
                background: '#fff',
                color: '#b45309',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              {printMethod === 'cloud_queue' ? 'Check Shop PC Status' : 'Check Local Agent'}
            </button>
            <button
              type="button"
              onClick={() =>
                printBarcodeLabels(
                  { barcode: '00041234', product_name: 'NP TEST TAG', purchase_rate_alias: 'HB2281102', mrp: 349 },
                  1,
                  { stickerType: 'jewellery_80x12', printMethod, sourcePage: 'test' }
                )
              }
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: '1px solid #065935',
                background: '#065935',
                color: '#fff',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              {printMethod === 'cloud_queue' ? 'Test 1 Shop Tag' : 'Test 1 TE244 Tag'}
            </button>
            <button
              type="button"
              onClick={handleDownloadSamplePrn}
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#334155',
                fontWeight: 700,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Download .PRN
            </button>
            {printMethod === 'cloud_queue' && (
              <button
                type="button"
                onClick={() => setShowCloudSetup((s) => !s)}
                style={{
                  padding: '4px 10px',
                  borderRadius: '5px',
                  border: '1px solid #1d4ed8',
                  background: showCloudSetup ? '#1d4ed8' : '#eff6ff',
                  color: showCloudSetup ? '#fff' : '#1d4ed8',
                  fontWeight: 800,
                  fontSize: '11px',
                  cursor: 'pointer'
                }}
              >
                {showCloudSetup ? 'Hide Shop PC Setup' : 'Shop PC Setup Command'}
              </button>
            )}
          </>
        ) : (
          showCalibration && (
            <button
              type="button"
              onClick={() => printJewelleryCalibration({ count: 10 })}
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: '1px solid #b45309',
                background: '#fff',
                color: '#b45309',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Print calibration test (10 tags)
            </button>
          )
        )}
      </div>

      {printMethod === 'cloud_queue' && showCloudSetup && (
        <div
          style={{
            marginTop: '8px',
            padding: '8px 10px',
            borderRadius: '6px',
            background: '#fff',
            border: '1px solid #bfdbfe',
            color: '#1e3a8a',
            fontSize: '11px'
          }}
        >
          <div style={{ fontWeight: 800, marginBottom: '4px' }}>
            Run once inside the <code style={{ background: '#eff6ff', padding: '1px 4px', borderRadius: '3px' }}>print-agent</code> folder on the Windows PC connected to TSC TE244:
          </div>
          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <code
              style={{
                flex: 1,
                minWidth: '220px',
                background: '#0f172a',
                color: '#f8fafc',
                padding: '6px 8px',
                borderRadius: '5px',
                fontSize: '10.5px',
                overflowX: 'auto',
                wordBreak: 'break-all'
              }}
            >
              {cloudSetupCommand}
            </code>
            <button
              type="button"
              onClick={handleCopySetupCommand}
              style={{
                padding: '5px 10px',
                borderRadius: '5px',
                border: '1px solid #1d4ed8',
                background: '#1d4ed8',
                color: '#fff',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              {copiedCmd ? '✓ Copied' : 'Copy Command'}
            </button>
            <button
              type="button"
              onClick={handleRotateKey}
              style={{
                padding: '5px 8px',
                borderRadius: '5px',
                border: '1px solid #cbd5e1',
                background: '#fff',
                color: '#475569',
                fontWeight: 700,
                fontSize: '10.5px',
                cursor: 'pointer'
              }}
              title="Generate a fresh secret key for print-agent"
            >
              Rotate Key
            </button>
          </div>
          <div style={{ marginTop: '4px', fontSize: '10px', color: '#475569' }}>
            After saving once, just open <strong>start-print-agent.bat</strong> (or <code style={{ background: '#f1f5f9', padding: '0 3px' }}>npm start</code>) on the billing PC. Any laptop or device in production can now click Print directly.
          </div>
        </div>
      )}

      <div style={{ fontSize: '10.5px', color: '#78350f', marginTop: '7px' }}>
        {printMethod === 'cloud_queue'
          ? 'Cloud Shop PC mode queues raw TSPL (with ₹ BITMAP) to your production backend; the billing PC print-agent picks it up within ~2 seconds and prints directly on USB TSC_TE244.'
          : printMethod === 'te244_usb'
            ? 'This PC USB sends raw 203 DPI TSPL directly to TSC_TE244 via local print-agent (http://127.0.0.1:9876). Printing from another computer? Switch to Cloud Shop PC above.'
            : <>In Chrome Print dialog choose <strong>Margins: None</strong> and <strong>Scale: 100%</strong>. If printing shifts ~13–15mm right, pick <strong>80×12mm (Full Roll)</strong> or switch to <strong>Cloud Shop PC</strong> above.</>}
      </div>
    </div>
  );
}

export default JewelleryLabelControls;
