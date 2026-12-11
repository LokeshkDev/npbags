'use client';

import React, { useEffect, useState } from 'react';
import { useLabelSettings, persistLabelSettings, LABEL_SETTINGS_DEFAULTS } from '../lib/labelSettings';
import { printBarcodeLabels, getLabelDetails } from '../lib/barcodeLabel';
import { NormalStickerPreview } from './NormalStickerPreview';

const SAMPLE_NORMAL_ITEM = {
  barcode: 'NP-9902',
  product_name: 'NP COTTON BAG',
  purchase_rate_alias: 'HB228',
  mrp: 349
};

function formatStep(step) {
  if (!step) return '0mm';
  return `${step > 0 ? '+' : ''}${step}mm`;
}

function StepControl({ label, value, min, max, step = 0.5, suffix = 'mm', onChange }) {
  const clampVal = (v) => Math.round(Math.max(min, Math.min(max, v)) * 10) / 10;
  return (
    <div
      style={{
        background: '#ffffff',
        border: '1px solid #bbf7d0',
        borderRadius: '6px',
        padding: '6px 8px',
        display: 'flex',
        flexDirection: 'column',
        gap: '4px'
      }}
    >
      <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#166534' }}>{label}</span>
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
 * Clean 35x25mm 3-Up normal sticker alignment + live 5-sticker roll preview panel.
 */
export function NormalLabelControls({ style, previewItem = null, previewItems = null, showPreview = true }) {
  const [settings] = useLabelSettings();
  const savedY = settings.normalOffsetY !== undefined ? Number(settings.normalOffsetY) : LABEL_SETTINGS_DEFAULTS.normalOffsetY;
  const savedX = settings.normalOffsetX !== undefined ? Number(settings.normalOffsetX) : LABEL_SETTINGS_DEFAULTS.normalOffsetX;
  const savedGap = settings.normalGapMm !== undefined ? Number(settings.normalGapMm) : LABEL_SETTINGS_DEFAULTS.normalGapMm;
  const savedPreset = settings.normalHeaderPreset || LABEL_SETTINGS_DEFAULTS.normalHeaderPreset;

  const [draft, setDraft] = useState(() => ({
    normalOffsetY: savedY,
    normalOffsetX: savedX,
    normalGapMm: savedGap,
    normalHeaderPreset: savedPreset
  }));
  const [savingPreview, setSavingPreview] = useState(false);
  const [saveBadge, setSaveBadge] = useState('');

  useEffect(() => {
    setDraft({
      normalOffsetY: savedY,
      normalOffsetX: savedX,
      normalGapMm: savedGap,
      normalHeaderPreset: savedPreset
    });
  }, [savedY, savedX, savedGap, savedPreset]);

  const currentY = draft.normalOffsetY;
  const currentX = draft.normalOffsetX;
  const currentGap = draft.normalGapMm;
  const isPreprinted = draft.normalHeaderPreset === 'preprinted' || currentY >= 3;
  const isDirty =
    currentY !== savedY ||
    currentX !== savedX ||
    currentGap !== savedGap ||
    draft.normalHeaderPreset !== savedPreset;
  const mergedPreviewSettings = { ...settings, ...draft };

  const validList = Array.isArray(previewItems)
    ? previewItems.filter((it) => it && (it.barcode || it.code || it.sku)).slice(0, 5)
    : [];
  const activePreviewItem = validList[0]
    || (previewItem && (previewItem.barcode || previewItem.code || previewItem.sku) ? previewItem : SAMPLE_NORMAL_ITEM);
  const activePreviewItems = validList.length > 0 ? validList : [activePreviewItem];
  const sampleInfo = getLabelDetails(activePreviewItem);

  const previewAligned = Math.abs(currentX) <= 2.5 && (!isPreprinted || currentY >= 5.0) && currentY <= 11.0;

  const handleTestPrint = () => {
    printBarcodeLabels(activePreviewItem, 3, {
      stickerType: 'normal_35x25',
      normalOffsetX: currentX,
      normalOffsetY: currentY,
      normalGapMm: currentGap
    });
  };

  const handleSavePreview = async () => {
    setSavingPreview(true);
    try {
      const res = await persistLabelSettings({
        normalOffsetX: currentX,
        normalOffsetY: currentY,
        normalGapMm: currentGap,
        normalHeaderPreset: draft.normalHeaderPreset
      });
      setSaveBadge(res?.syncedToServer ? '✓ Saved for Print' : '✓ Saved locally');
      setTimeout(() => setSaveBadge(''), 3000);
    } finally {
      setSavingPreview(false);
    }
  };

  const handleReset = async () => {
    const defaults = {
      normalOffsetY: LABEL_SETTINGS_DEFAULTS.normalOffsetY,
      normalOffsetX: LABEL_SETTINGS_DEFAULTS.normalOffsetX,
      normalGapMm: LABEL_SETTINGS_DEFAULTS.normalGapMm,
      normalHeaderPreset: LABEL_SETTINGS_DEFAULTS.normalHeaderPreset
    };
    setDraft(defaults);
    await persistLabelSettings(defaults);
    setSaveBadge('✓ Reset & Saved');
    setTimeout(() => setSaveBadge(''), 2500);
  };

  return (
    <div
      style={{
        background: '#f0fdf4',
        border: '1px solid #bbf7d0',
        borderRadius: '8px',
        padding: '10px 12px',
        fontSize: '11.5px',
        color: '#166534',
        ...style
      }}
    >
      <div style={{ display: 'flex', gap: '14px', alignItems: 'center', flexWrap: 'wrap' }}>
        {/* Left: Clean Roll Preset & X/Y/Gap Controls */}
        <div style={{ flex: '1 1 360px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: '10px' }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: '6px' }}>
            <span style={{ fontWeight: 800, color: '#14532d' }}>
              Normal Sticker (35×25mm · 3-Up · 110mm roll)
            </span>
            <span style={{ fontSize: '10.5px', fontWeight: 800, background: '#dcfce7', padding: '2px 7px', borderRadius: '4px' }}>
              Top {currentY}mm · X {formatStep(currentX)} · Gap {currentGap}mm
            </span>
          </div>

          <div style={{ display: 'flex', gap: '6px', alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '11px', fontWeight: 800 }}>Roll type:</span>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, normalOffsetY: 7.0, normalHeaderPreset: 'preprinted' }))}
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: isPreprinted ? '1.5px solid #16a34a' : '1px solid #cbd5e1',
                background: isPreprinted ? '#16a34a' : '#ffffff',
                color: isPreprinted ? '#ffffff' : '#334155',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Pre-printed Logo (7mm)
            </button>
            <button
              type="button"
              onClick={() => setDraft((prev) => ({ ...prev, normalOffsetY: 0.5, normalHeaderPreset: 'plain' }))}
              style={{
                padding: '4px 10px',
                borderRadius: '5px',
                border: !isPreprinted ? '1.5px solid #16a34a' : '1px solid #cbd5e1',
                background: !isPreprinted ? '#16a34a' : '#ffffff',
                color: !isPreprinted ? '#ffffff' : '#334155',
                fontWeight: 800,
                fontSize: '11px',
                cursor: 'pointer'
              }}
            >
              Plain White (0.5mm)
            </button>
          </div>

          <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
            <StepControl
              label="X Align (Left/Right)"
              value={currentX}
              min={-5}
              max={5}
              onChange={(val) => setDraft((prev) => ({ ...prev, normalOffsetX: val }))}
            />
            <StepControl
              label="Y / Top Offset"
              value={currentY}
              min={0}
              max={15}
              onChange={(val) => setDraft((prev) => ({ ...prev, normalOffsetY: val }))}
            />
            <StepControl
              label="Sticker Row Gap"
              value={currentGap}
              min={0}
              max={8}
              onChange={(val) => setDraft((prev) => ({ ...prev, normalGapMm: val }))}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={handleSavePreview}
              disabled={savingPreview}
              style={{
                padding: '5px 12px',
                borderRadius: '5px',
                border: isDirty ? '1.5px solid #1d4ed8' : '1px solid #cbd5e1',
                background: isDirty ? '#1d4ed8' : '#065935',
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
              Test Print 1 Row (3x)
            </button>
            <button
              type="button"
              onClick={handleReset}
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
              <span style={{ fontSize: '10px', fontWeight: 800, color: '#1d4ed8' }}>
                Click Save Preview to apply to print
              </span>
            )}
            {saveBadge && (
              <span style={{ fontSize: '10.5px', fontWeight: 800, color: '#065935' }}>
                {saveBadge}
              </span>
            )}
          </div>
        </div>

        {/* Right: Physical 3-Up Roll Preview (Up to 5 Stickers) */}
        {showPreview && (
          <div
            style={{
              flex: '0 1 355px',
              minWidth: '270px',
              background: '#ffffff',
              border: '1px solid #bbf7d0',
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
                {previewAligned ? '✓ Clears header & fits 35×25mm' : '⚠ Overlaps header / edge'}
              </span>
            </div>

            <div style={{ display: 'flex', justifyContent: 'center' }}>
              <NormalStickerPreview
                item={activePreviewItem}
                items={activePreviewItems}
                previewCount={5}
                settingsOverride={mergedPreviewSettings}
                zoom={0.72}
                showRollContext
              />
            </div>

            <div style={{ fontSize: '10.5px', color: '#475569', lineHeight: 1.35, borderTop: '1px dashed #e2e8f0', paddingTop: '5px' }}>
              <div style={{ fontWeight: 800, color: '#0f172a', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                {activePreviewItems.length > 1
                  ? `Previewing ${activePreviewItems.length} stickers (${activePreviewItem.barcode}…)`
                  : `${activePreviewItem.barcode} · MRP ₹${sampleInfo.mrp}${sampleInfo.productName ? ` · ${sampleInfo.productName}` : ''}`}
              </div>
              <div style={{ fontSize: '10px', color: '#64748b', marginTop: '2px' }}>
                Up to 5 stickers · 3-Up 35×25mm · Top {currentY}mm · Row gap {currentGap}mm
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

export default NormalLabelControls;
