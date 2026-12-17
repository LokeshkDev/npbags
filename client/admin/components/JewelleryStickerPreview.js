'use client';

import React from 'react';
import {
  renderJewelleryStickerHTML,
  JEWELLERY_TAG_CSS,
  JEWELLERY
} from '../lib/jewelleryLabel';
import { useLabelSettings } from '../lib/labelSettings';

/**
 * Physical SVG path matching the die-cut 80x12mm NT W/O Folding jewellery roll:
 * 50mm x 12mm rounded printable body + 30mm narrowed rat-tail loop & clasp.
 */
const DIE_CUT_TAG_PATH =
  'M 1.4,0 L 48.2,0 C 49.4,0 50.2,0.8 50.6,2.2 C 51.0,3.4 51.8,4.0 53.2,4.0 ' +
  'L 70.5,4.0 C 71.5,4.0 72.1,3.2 73.2,3.2 L 77.8,3.2 C 79.1,3.2 80,4.1 80,5.4 ' +
  'L 80,7.2 C 80,8.5 79.1,9.4 77.8,9.4 L 73.2,9.4 C 72.1,9.4 71.5,8.6 70.5,8.6 ' +
  'L 53.2,8.6 C 51.8,8.6 51.0,9.2 50.6,10.2 C 50.2,11.3 49.4,12.0 48.2,12.0 ' +
  'L 1.4,12.0 C 0.6,12.0 0,11.4 0,10.6 L 0,1.4 C 0,0.6 0.6,0 1.4,0 Z';

function DieCutShape({ muted = false }) {
  return (
    <svg
      viewBox={`0 0 ${JEWELLERY.widthMm} ${JEWELLERY.heightMm}`}
      width="100%"
      height="100%"
      preserveAspectRatio="none"
      style={{ display: 'block', pointerEvents: 'none' }}
    >
      <path
        d={DIE_CUT_TAG_PATH}
        fill={muted ? '#f8fafc' : '#ffffff'}
        stroke="#94a3b8"
        strokeWidth="0.25"
      />
      {!muted && (
        <rect
          x="1"
          y="0.7"
          width="48"
          height="10.6"
          rx="0.7"
          fill="none"
          stroke="#cbd5e1"
          strokeWidth="0.18"
          strokeDasharray="1 0.8"
        />
      )}
    </svg>
  );
}

/**
 * Live, physical-roll-accurate preview of the 80x12mm jewellery tag.
 * Renders up to 5 stickers on the grey backing liner with exact print
 * dimensions (50x12mm body + 30mm tail), live X/Y shifts, and gap spacing.
 */
export function JewelleryStickerPreview({
  item,
  items = null,
  previewCount = 5,
  zoom = 0.94,
  showRollContext = true,
  settingsOverride = null,
  style
}) {
  const [storedSettings] = useLabelSettings();
  const settings = settingsOverride || storedSettings;

  const offsetX = Number(settings?.offsetX || 0);
  const offsetY = Number(settings?.offsetY || 0);
  const topMarginMm = settings?.topMarginMm !== undefined ? Number(settings.topMarginMm) : JEWELLERY.defaultTopMarginMm;
  const barWidthReduction = settings?.jewelBarWidthReduction !== undefined
    ? Number(settings.jewelBarWidthReduction)
    : 0.16;
  const rawGap = settings?.gapMm !== undefined && settings?.gapMm !== null ? Number(settings.gapMm) : JEWELLERY.gapMm;
  const gapMm = Math.max(-6, Math.min(6, Number.isFinite(rawGap) ? rawGap : JEWELLERY.gapMm));

  const maxCount = Math.max(1, Math.min(5, Number(previewCount) || 5));
  const rawList = Array.isArray(items) && items.length > 0 ? items.filter(Boolean) : [item || {}];
  const stickerItems = showRollContext
    ? (rawList.length > 1
        ? rawList.slice(0, maxCount)
        : Array.from({ length: maxCount }, () => rawList[0]))
    : [rawList[0]];

  const renderedStickers = stickerItems.map((entry) =>
    renderJewelleryStickerHTML(entry, { offsetX, offsetY, topMarginMm, barWidthReduction })
  );

  const scale = Number(zoom) || 0.94;
  const linerPadXMm = 2;
  const linerPadYMm = 1.8;
  const linerWidthMm = JEWELLERY.widthMm + linerPadXMm * 2;
  const linerHeightMm = Math.max(
    linerPadYMm * 2 + JEWELLERY.heightMm,
    linerPadYMm * 2 +
      JEWELLERY.heightMm * renderedStickers.length +
      gapMm * Math.max(0, renderedStickers.length - 1)
  );

  const isEdgeWarning =
    Math.abs(offsetX) > 2.5 ||
    topMarginMm + offsetY < 0.3 ||
    topMarginMm + offsetY > 3.2;

  return (
    <div style={{ display: 'inline-block', lineHeight: 0, maxWidth: '100%', ...style }}>
      <style dangerouslySetInnerHTML={{ __html: JEWELLERY_TAG_CSS }} />
      <div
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
            position: 'relative',
            boxSizing: 'border-box'
          }}
        >
          {renderedStickers.map((html, idx) => (
            <React.Fragment key={`jewel-prev-${idx}`}>
              {idx > 0 && gapMm > 0 && (
                <div
                  style={{
                    height: `${gapMm}mm`,
                    width: `${JEWELLERY.bodyWidthMm}mm`,
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'center',
                    fontSize: '4.3pt',
                    fontWeight: 800,
                    color: '#475569',
                    lineHeight: 1,
                    letterSpacing: '0.2px',
                    overflow: 'hidden'
                  }}
                >
                  {gapMm >= 1.8 ? `↕ ${gapMm}mm gap` : ''}
                </div>
              )}
              <div
                style={{
                  position: 'relative',
                  width: `${JEWELLERY.widthMm}mm`,
                  height: `${JEWELLERY.heightMm}mm`,
                  marginTop: idx > 0 && gapMm < 0 ? `${gapMm}mm` : undefined
                }}
              >
                <div style={{ position: 'absolute', inset: 0 }}>
                  <DieCutShape />
                </div>
                <div
                  style={{
                    position: 'relative',
                    width: `${JEWELLERY.widthMm}mm`,
                    height: `${JEWELLERY.heightMm}mm`,
                    overflow: 'hidden'
                  }}
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              </div>
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  );
}

export default JewelleryStickerPreview;
