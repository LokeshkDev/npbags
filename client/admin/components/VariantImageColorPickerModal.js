'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Modal } from './Modal';
import { fetchAdminMediaBlobUrl, resolveAdminImageUrl } from '../lib/api';
import {
  extractDominantColorsFromRgba,
  rgbToHex,
  suggestColorNameFromHex
} from '../lib/colorFromImage';

/**
 * Interactive color picker modal that loads any uploaded product / variant image
 * into a canvas, extracts dominant swatches, and lets the user click any pixel to
 * sample an exact hex color (+ suggested name) for the variant.
 */
export function VariantImageColorPickerModal({
  isOpen,
  onClose,
  images = [],
  initialColor = '#000000',
  initialColorName = '',
  onApply
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const [pickedHex, setPickedHex] = useState(initialColor || '#000000');
  const [hoverHex, setHoverHex] = useState('');
  const [palette, setPalette] = useState([]);
  const [updateNameToo, setUpdateNameToo] = useState(() => {
    const trimmed = String(initialColorName || '').trim().toLowerCase();
    return !trimmed || trimmed === 'standard' || trimmed === 'default';
  });
  const [customColorName, setCustomColorName] = useState(initialColorName || '');
  const [loadingImage, setLoadingImage] = useState(false);
  const [canvasReady, setCanvasReady] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [eyeDropperSupported, setEyeDropperSupported] = useState(false);

  const canvasRef = useRef(null);
  const objectUrlToRevokeRef = useRef('');

  useEffect(() => {
    setEyeDropperSupported(typeof window !== 'undefined' && typeof window.EyeDropper === 'function');
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    setActiveIndex(0);
    setPickedHex(initialColor || '#000000');
    setHoverHex('');
    const trimmed = String(initialColorName || '').trim().toLowerCase();
    const shouldSuggest = !trimmed || trimmed === 'standard' || trimmed === 'default';
    setUpdateNameToo(shouldSuggest);
    setCustomColorName(shouldSuggest ? suggestColorNameFromHex(initialColor) : initialColorName);
  }, [isOpen, initialColor, initialColorName]);

  const activeImage = images[activeIndex] || null;

  useEffect(() => {
    if (!isOpen || !activeImage?.url) return undefined;
    let cancelled = false;

    const cleanupPrevBlob = () => {
      if (objectUrlToRevokeRef.current && objectUrlToRevokeRef.current.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(objectUrlToRevokeRef.current);
        } catch {}
        objectUrlToRevokeRef.current = '';
      }
    };

    const drawSourceOnCanvas = (imgSrc, isBlobOrData) =>
      new Promise((resolve, reject) => {
        const img = new Image();
        if (!isBlobOrData) {
          img.crossOrigin = 'anonymous';
        }
        img.onload = () => {
          if (cancelled) return resolve();
          const canvas = canvasRef.current;
          if (!canvas) return resolve();
          const maxW = 540;
          const maxH = 380;
          const ratio = Math.min(maxW / (img.naturalWidth || 1), maxH / (img.naturalHeight || 1), 1);
          const drawW = Math.max(1, Math.round((img.naturalWidth || 1) * ratio));
          const drawH = Math.max(1, Math.round((img.naturalHeight || 1) * ratio));
          canvas.width = drawW;
          canvas.height = drawH;
          const ctx = canvas.getContext('2d', { willReadFrequently: true });
          ctx.clearRect(0, 0, drawW, drawH);
          ctx.drawImage(img, 0, 0, drawW, drawH);

          try {
            const imgData = ctx.getImageData(0, 0, drawW, drawH);
            const extracted = extractDominantColorsFromRgba(imgData.data, 8);
            setPalette(extracted);
          } catch (secErr) {
            reject(secErr);
            return;
          }
          resolve();
        };
        img.onerror = () => reject(new Error('Could not load image into color sampler'));
        img.src = imgSrc;
      });

    (async () => {
      setLoadingImage(true);
      setLoadError('');
      setCanvasReady(false);
      setPalette([]);
      cleanupPrevBlob();

      try {
        const rawUrl = activeImage.url;
        const isLocalInline = rawUrl.startsWith('blob:') || rawUrl.startsWith('data:');
        if (isLocalInline) {
          await drawSourceOnCanvas(rawUrl, true);
          if (!cancelled) setCanvasReady(true);
        } else {
          try {
            const proxiedBlobUrl = await fetchAdminMediaBlobUrl(rawUrl);
            if (cancelled) {
              if (proxiedBlobUrl.startsWith('blob:')) URL.revokeObjectURL(proxiedBlobUrl);
              return;
            }
            if (proxiedBlobUrl.startsWith('blob:') && proxiedBlobUrl !== rawUrl) {
              objectUrlToRevokeRef.current = proxiedBlobUrl;
            }
            await drawSourceOnCanvas(proxiedBlobUrl, true);
            if (!cancelled) setCanvasReady(true);
          } catch {
            // Do NOT set crossOrigin="anonymous" on remote R2 images without CORS headers;
            // fall back cleanly to plain <img> preview + native window.EyeDropper.
            if (!cancelled) setCanvasReady(false);
          }
        }
      } catch (err) {
        if (!cancelled) {
          setLoadError(err?.message || 'Unable to load this image');
        }
      } finally {
        if (!cancelled) setLoadingImage(false);
      }
    })();

    return () => {
      cancelled = true;
      cleanupPrevBlob();
    };
  }, [isOpen, activeImage?.url]);

  const sampleCanvasPixel = (clientX, clientY) => {
    const canvas = canvasRef.current;
    if (!canvas || !canvas.width || !canvas.height) return null;
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    const x = Math.max(0, Math.min(canvas.width - 1, Math.floor(((clientX - rect.left) / rect.width) * canvas.width)));
    const y = Math.max(0, Math.min(canvas.height - 1, Math.floor(((clientY - rect.top) / rect.height) * canvas.height)));
    try {
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      const pixel = ctx.getImageData(x, y, 1, 1).data;
      return rgbToHex(pixel[0], pixel[1], pixel[2]);
    } catch {
      return null;
    }
  };

  const selectHex = (hex) => {
    if (!hex) return;
    const upper = String(hex).toUpperCase();
    setPickedHex(upper);
    if (updateNameToo) {
      setCustomColorName(suggestColorNameFromHex(upper));
    }
  };

  const handleNativeEyeDropper = async () => {
    if (typeof window === 'undefined' || typeof window.EyeDropper !== 'function') return;
    try {
      const dropper = new window.EyeDropper();
      const result = await dropper.open();
      if (result?.sRGBHex) {
        selectHex(result.sRGBHex);
      }
    } catch {
      // User cancelled Escape in EyeDropper
    }
  };

  const handleConfirm = () => {
    onApply?.({
      color_hex: pickedHex,
      ...(updateNameToo && customColorName.trim() ? { color_name: customColorName.trim() } : {})
    });
    onClose?.();
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Pick Variant Color from Uploaded Image"
      fullScreen={false}
      maxWidth="700px"
      maxHeight="90vh"
    >
      {images.length === 0 ? (
        <div style={{ padding: '28px 16px', textAlign: 'center', color: '#475569', background: '#f8fafc', borderRadius: '10px', border: '1px dashed #cbd5e1' }}>
          <div style={{ fontSize: '14px', fontWeight: 700, marginBottom: '6px' }}>No uploaded product image available yet</div>
          <div style={{ fontSize: '12.5px', color: '#64748b' }}>
            Upload or select an image on this variant or product cover first, then click <strong>Pick from Image</strong>.
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
          {/* Source Image Selector (if multiple uploaded images exist on product) */}
          {images.length > 1 && (
            <div style={{ display: 'flex', gap: '8px', overflowX: 'auto', paddingBottom: '4px' }}>
              {images.map((img, i) => {
                const isSelected = i === activeIndex;
                return (
                  <button
                    key={`${img.url}-${i}`}
                    type="button"
                    onClick={() => setActiveIndex(i)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: '6px',
                      padding: '4px 8px',
                      borderRadius: '8px',
                      border: isSelected ? '2px solid #065935' : '1px solid #cbd5e1',
                      background: isSelected ? '#ecfdf5' : '#ffffff',
                      cursor: 'pointer',
                      flexShrink: 0
                    }}
                  >
                    <img
                      src={resolveAdminImageUrl(img.url)}
                      alt={img.label || `Image ${i + 1}`}
                      style={{ width: '28px', height: '28px', objectFit: 'cover', borderRadius: '4px' }}
                    />
                    <span style={{ fontSize: '11.5px', fontWeight: 700, color: '#1e293b' }}>
                      {img.label || `Photo ${i + 1}`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
            <span style={{ fontSize: '12px', color: '#475569' }}>
              {canvasReady
                ? 'Click anywhere on the image below or pick a detected swatch.'
                : eyeDropperSupported
                  ? 'Click "Eyedropper" and tap any pixel on the photo below to pick its exact color.'
                  : 'Use the color selector below to match the color shown in the photo.'}
            </span>
            {eyeDropperSupported && (
              <button
                type="button"
                className="admin-btn admin-btn-outline"
                onClick={handleNativeEyeDropper}
                style={{ fontSize: '12px', padding: '5px 12px', fontWeight: 700 }}
              >
                Pick Pixel (Eyedropper)
              </button>
            )}
          </div>

          {/* Interactive Pixel Sampler Canvas (or safe non-CORS Image + EyeDropper fallback) */}
          <div
            style={{
              position: 'relative',
              minHeight: '220px',
              maxHeight: '390px',
              background: '#f8fafc',
              borderRadius: '10px',
              border: '1px solid #e2e8f0',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '8px',
              overflow: 'hidden'
            }}
          >
            {loadingImage && (
              <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', background: 'rgba(255,255,255,0.8)', zIndex: 2, fontSize: '13px', fontWeight: 700, color: '#334155' }}>
                Loading image sampler...
              </div>
            )}

            {loadError ? (
              <div style={{ padding: '16px', textAlign: 'center', color: '#b91c1c', fontSize: '12.5px', fontWeight: 600 }}>
                {loadError}
              </div>
            ) : (
              <>
                <canvas
                  ref={canvasRef}
                  onMouseMove={(e) => {
                    const hex = sampleCanvasPixel(e.clientX, e.clientY);
                    if (hex) setHoverHex(hex);
                  }}
                  onMouseLeave={() => setHoverHex('')}
                  onClick={(e) => {
                    const hex = sampleCanvasPixel(e.clientX, e.clientY);
                    if (hex) selectHex(hex);
                  }}
                  style={{
                    maxWidth: '100%',
                    maxHeight: '370px',
                    cursor: 'crosshair',
                    borderRadius: '6px',
                    display: canvasReady ? 'block' : 'none'
                  }}
                  title="Click anywhere on image to pick color"
                />
                {!canvasReady && activeImage?.url && (
                  <img
                    src={resolveAdminImageUrl(activeImage.url)}
                    alt={activeImage.label || 'Product preview'}
                    onClick={() => eyeDropperSupported && handleNativeEyeDropper()}
                    style={{
                      maxWidth: '100%',
                      maxHeight: '370px',
                      objectFit: 'contain',
                      borderRadius: '6px',
                      display: 'block',
                      cursor: eyeDropperSupported ? 'crosshair' : 'default'
                    }}
                    title={eyeDropperSupported ? 'Click to launch Eyedropper on this photo' : activeImage.label}
                  />
                )}
              </>
            )}
          </div>

          {/* Auto-detected Swatches from Image */}
          {palette.length > 0 && (
            <div>
              <div style={{ fontSize: '11px', fontWeight: 800, color: '#475569', textTransform: 'uppercase', marginBottom: '6px' }}>
                Detected Colors in Photo
              </div>
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                {palette.map((hex) => {
                  const isActive = pickedHex.toUpperCase() === hex.toUpperCase();
                  return (
                    <button
                      key={hex}
                      type="button"
                      onClick={() => selectHex(hex)}
                      title={`${suggestColorNameFromHex(hex)} (${hex})`}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: '6px',
                        padding: '4px 8px',
                        borderRadius: '999px',
                        border: isActive ? '2px solid #065935' : '1px solid #cbd5e1',
                        background: isActive ? '#ecfdf5' : '#ffffff',
                        cursor: 'pointer'
                      }}
                    >
                      <span
                        style={{
                          width: '16px',
                          height: '16px',
                          borderRadius: '50%',
                          background: hex,
                          border: '1px solid rgba(0,0,0,0.18)',
                          display: 'inline-block'
                        }}
                      />
                      <span style={{ fontSize: '11px', fontFamily: 'monospace', fontWeight: 700, color: '#1e293b' }}>
                        {hex}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Selected Color Summary & Optional Name Update */}
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: '12px',
              flexWrap: 'wrap',
              padding: '10px 12px',
              background: '#f8fafc',
              borderRadius: '8px',
              border: '1px solid #e2e8f0'
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap' }}>
              <input
                type="color"
                value={pickedHex}
                onChange={(e) => selectHex(e.target.value)}
                title="Fine-tune color"
                style={{
                  width: '36px',
                  height: '36px',
                  padding: 0,
                  border: '2px solid #cbd5e1',
                  borderRadius: '8px',
                  background: 'none',
                  cursor: 'pointer'
                }}
              />
              <div>
                <div style={{ fontSize: '12.5px', fontWeight: 800, color: '#0f172a', fontFamily: 'monospace' }}>
                  Selected: {pickedHex}
                  {hoverHex ? <span style={{ color: '#64748b', marginLeft: '8px', fontWeight: 600 }}>Hover: {hoverHex}</span> : null}
                </div>
                <div style={{ fontSize: '11.5px', color: '#475569' }}>
                  Suggested: <strong>{suggestColorNameFromHex(pickedHex) || 'Custom'}</strong>
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' }}>
              <label style={{ display: 'inline-flex', alignItems: 'center', gap: '5px', fontSize: '12px', fontWeight: 600, color: '#334155', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={updateNameToo}
                  onChange={(e) => {
                    const checked = e.target.checked;
                    setUpdateNameToo(checked);
                    if (checked && !customColorName.trim()) {
                      setCustomColorName(suggestColorNameFromHex(pickedHex));
                    }
                  }}
                />
                Set Color Name:
              </label>
              {updateNameToo && (
                <input
                  type="text"
                  className="form-control"
                  value={customColorName}
                  onChange={(e) => setCustomColorName(e.target.value)}
                  placeholder="Color Name"
                  style={{ width: '140px', height: '32px', fontSize: '12px' }}
                />
              )}
            </div>
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
            <button type="button" className="admin-btn admin-btn-outline" onClick={onClose}>
              Cancel
            </button>
            <button type="button" className="admin-btn admin-btn-primary" onClick={handleConfirm}>
              Apply Color
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}

export default VariantImageColorPickerModal;
