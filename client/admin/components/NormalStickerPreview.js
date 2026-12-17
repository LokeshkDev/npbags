'use client';

import React from 'react';
import { renderNormalSticker, buildNormalStickerCss } from '../lib/barcodeLabel';
import { useLabelSettings } from '../lib/labelSettings';

/**
 * Live physical-roll preview for the 35x25mm 3-Up (110mm wide) thermal roll.
 * Displays up to 5 stickers across 3-in-a-row rows on grey thermal liner,
 * with live Top Offset (Y), X Align, Row Gap, and pre-printed logo zone.
 */
export function NormalStickerPreview({
  item,
  items = null,
  previewCount = 5,
  zoom = 0.68,
  showRollContext = true,
  settingsOverride = null,
  style
}) {
  const [storedSettings] = useLabelSettings();
  const settings = settingsOverride || storedSettings;

  const offsetY = settings?.normalOffsetY !== undefined ? Number(settings.normalOffsetY) : 7.0;
  const offsetX = settings?.normalOffsetX !== undefined ? Number(settings.normalOffsetX) : 0;
  const gapMm = settings?.normalGapMm !== undefined ? Math.max(0, Math.min(8, Number(settings.normalGapMm))) : 2;
  const isPreprinted = settings?.normalHeaderPreset === 'preprinted' || offsetY >= 3;

  const maxCount = Math.max(1, Math.min(5, Number(previewCount) || 5));
  const rawList = Array.isArray(items) && items.length > 0 ? items.filter(Boolean) : [item || {}];
  const stickerItems = showRollContext
    ? (rawList.length > 1
        ? rawList.slice(0, maxCount)
        : Array.from({ length: maxCount }, () => rawList[0]))
    : [rawList[0]];

  const rows = [];
  for (let i = 0; i < stickerItems.length; i += 3) {
    rows.push(stickerItems.slice(i, i + 3));
  }

  const scale = Number(zoom) || 0.68;
  const linerPadXMm = 2;
  const linerPadYMm = 2;
  const rollWidthMm = 110;
  const linerWidthMm = rollWidthMm + linerPadXMm * 2;
  const rowHeightMm = 25;
  const linerHeightMm =
    linerPadYMm * 2 +
    rows.length * rowHeightMm +
    Math.max(0, rows.length - 1) * gapMm;

  const isEdgeWarning =
    Math.abs(offsetX) > 2.5 ||
    (isPreprinted && offsetY < 5.0) ||
    offsetY > 11.0;

  const sharedCss = buildNormalStickerCss({ offsetY, offsetX, scope: '.npg-norm-prev' });

  return (
    <div style={{ display: 'inline-block', lineHeight: 0, maxWidth: '100%', ...style }}>
      <style>{`
        ${sharedCss}
        .npg-norm-prev .barcode-sticker {
          border-radius: 1.2mm;
          border: 0.25mm solid #94a3b8 !important;
          color: #000000;
          font-family: Arial, sans-serif;
          font-weight: 600;
        }
      `}</style>
      <div
        className="npg-norm-prev"
        style={{
          width: `calc(${linerWidthMm}mm * ${scale})`,
          maxWidth: '100%',
          maxHeight: showRollContext ? '220px' : undefined,
          overflowY: showRollContext ? 'auto' : 'hidden',
          overflowX: 'hidden',
          borderRadius: '6px',
          border: isEdgeWarning ? '1.5px solid #f59e0b' : '1px solid #cbd5e1',
          background: '#d6d3d1',
          boxShadow: 'inset 0 1px 3px rgba(15,23,42,0.12)'
        }}
      >
        <div
          style={{
            width: `${linerWidthMm}mm`,
            height: `${linerHeightMm}mm`,
            padding: `${linerPadYMm}mm ${linerPadXMm}mm`,
            transform: scale !== 1 ? `scale(${scale})` : undefined,
            transformOrigin: 'top left',
            boxSizing: 'border-box'
          }}
        >
          {rows.map((row, rowIdx) => (
            <React.Fragment key={`norm-row-${rowIdx}`}>
              {rowIdx > 0 && (
                <div
                  style={{
                    height: `${gapMm}mm`,
                    width: `${rollWidthMm}mm`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '5.5pt',
                    fontWeight: 800,
                    color: '#475569',
                    lineHeight: 1
                  }}
                >
                  ↕ {gapMm}mm row gap
                </div>
              )}
              <div
                style={{
                  display: 'flex',
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  width: `${rollWidthMm}mm`,
                  height: `${rowHeightMm}mm`,
                  padding: '0 1mm',
                  boxSizing: 'border-box'
                }}
              >
                {row.map((entry, colIdx) => {
                  const stickerHtml = renderNormalSticker(entry || {});
                  return (
                    <div key={`norm-cell-${rowIdx}-${colIdx}`} style={{ position: 'relative', width: '34.5mm', height: '25mm' }}>
                      {isPreprinted && (
                        <div
                          style={{
                            position: 'absolute',
                            top: '0.6mm',
                            left: '1mm',
                            right: '1mm',
                            height: '5mm',
                            border: '0.25mm dashed #93c5fd',
                            background: 'rgba(239, 246, 255, 0.85)',
                            borderRadius: '0.6mm',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '5.2pt',
                            fontWeight: 800,
                            color: '#1d4ed8',
                            zIndex: 2,
                            pointerEvents: 'none'
                          }}
                        >
                          NP SIGNATURE (PRE-PRINTED)
                        </div>
                      )}
                      <div dangerouslySetInnerHTML={{ __html: stickerHtml }} />
                    </div>
                  );
                })}
                {Array.from({ length: Math.max(0, 3 - row.length) }).map((_, emptyIdx) => (
                  <div
                    key={`norm-empty-${rowIdx}-${emptyIdx}`}
                    style={{
                      width: '34.5mm',
                      height: '25mm',
                      borderRadius: '1.2mm',
                      border: '0.25mm dashed #94a3b8',
                      background: 'rgba(255,255,255,0.45)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                      fontSize: '5.5pt',
                      fontWeight: 700,
                      color: '#64748b'
                    }}
                  >
                    EMPTY SLOT
                  </div>
                ))}
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

export default NormalStickerPreview;
