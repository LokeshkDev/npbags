'use client';

import React, { useCallback, useEffect, useState } from 'react';
import { useLabelSettings, hasExplicitPrintMethodPreference } from '../lib/labelSettings';
import {
  printJewelleryCalibration,
  printBarcodeLabels,
  downloadTsplPrnFile
} from '../lib/barcodeLabel';
import { buildTE244JewelleryTSPL } from '../lib/tsplLabel';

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
  const [printToast, setPrintToast] = useState(null);

  const printMethod = settings.printMethod || 'browser';
  const agentPrintUrl = settings.tscAgentUrl || 'http://127.0.0.1:9876/print-tag';
  const agentHealthUrl = agentPrintUrl.replace(/\/print-tag\/?$/, '/health');

  const checkAgentHealth = useCallback(async (autoEnableIfUnset = false) => {
    setAgentStatus('checking');
    try {
      const res = await fetch(agentHealthUrl, {
        method: 'GET',
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(2000) : undefined
      });
      const data = await res.json().catch(() => ({}));
      if (res.ok && data?.ok) {
        setAgentStatus('online');
        setAgentDetail(data.printerShare || '\\\\localhost\\TSC_TE244');
        if (autoEnableIfUnset && !hasExplicitPrintMethodPreference()) {
          updateSettings({ printMethod: 'te244_usb' });
        }
      } else {
        setAgentStatus('offline');
        setAgentDetail('');
      }
    } catch {
      setAgentStatus('offline');
      setAgentDetail('');
    }
  }, [agentHealthUrl, updateSettings]);

  useEffect(() => {
    checkAgentHealth(true);
  }, [checkAgentHealth]);

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const onPrinted = (e) => {
      const detail = e?.detail || {};
      if (detail.ok) {
        setPrintToast({ ok: true, text: `✓ Sent ${detail.totalLabels || 1} label(s) to TSC TE244 USB` });
      } else {
        setPrintToast({ ok: false, text: detail.error || 'Could not reach TSC TE244 Print Agent' });
      }
      setTimeout(() => setPrintToast(null), 4500);
    };
    window.addEventListener('npgrand:tspl-printed', onPrinted);
    return () => window.removeEventListener('npgrand:tspl-printed', onPrinted);
  }, []);

  const handleDownloadSamplePrn = () => {
    const payload = buildTE244JewelleryTSPL(
      { barcode: '00041234', product_name: 'NP TEST TAG', purchase_rate_alias: 'HB2281102', mrp: 349 },
      1,
      { offsetX: settings.offsetX, offsetY: settings.offsetY }
    );
    downloadTsplPrnFile(payload.bytes, 'te244-sample-tag.prn');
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
          onClick={() => updateSettings({ printMethod: 'te244_usb' })}
        >
          TSC TE244 USB (Direct 80×12mm TSPL)
        </StepButton>
        {printMethod === 'te244_usb' && (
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
                ? '● Agent Offline (start print-agent on 127.0.0.1:9876)'
                : '● Checking Agent...'}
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
        {printMethod === 'te244_usb' ? (
          <>
            <button
              type="button"
              onClick={() => checkAgentHealth(false)}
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
              Check TE244 Agent
            </button>
            <button
              type="button"
              onClick={() =>
                printBarcodeLabels(
                  { barcode: '00041234', product_name: 'NP TEST TAG', purchase_rate_alias: 'HB2281102', mrp: 349 },
                  1,
                  { stickerType: 'jewellery_80x12', printMethod: 'te244_usb' }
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
              Test 1 TE244 Tag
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

      <div style={{ fontSize: '10.5px', color: '#78350f', marginTop: '7px' }}>
        {printMethod === 'te244_usb'
          ? 'Direct TSPL sends raw 203 DPI coordinates (Flap 1 Barcode | Center Divider | Flap 2 MRP with ₹ BITMAP & Details | Blank Tail) straight to TSC_TE244 via print-agent (http://127.0.0.1:9876).'
          : <>In Chrome Print dialog choose <strong>Margins: None</strong> and <strong>Scale: 100%</strong>. If printing shifts ~13–15mm right, pick <strong>80×12mm (Full Roll)</strong> or switch to <strong>TSC TE244 USB</strong> above.</>}
      </div>
    </div>
  );
}

export default JewelleryLabelControls;
