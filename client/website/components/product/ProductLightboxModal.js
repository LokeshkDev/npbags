'use client';

import React from 'react';

export function ProductLightboxModal({
  productName,
  gallery,
  activeImage,
  setActiveImage,
  currentImgIndex,
  zoomLevel,
  panPosition,
  isDragging,
  handleZoomIn,
  handleZoomOut,
  handleResetZoom,
  handlePrevImage,
  handleNextImage,
  handleMouseDown,
  handleMouseMove,
  handleMouseUp,
  handleWheel,
  handleDoubleClick,
  closeLightbox
}) {
  return (
    <div
      className="pdp-lightbox-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Product Image Zoom Lightbox"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeLightbox();
      }}
    >
      {/* Header Bar */}
      <div className="pdp-lightbox-header">
        <div className="pdp-lightbox-title-box">
          <span className="pdp-lightbox-title">{productName}</span>
          {gallery.length > 0 && (
            <span className="pdp-lightbox-counter">
              {currentImgIndex + 1} / {gallery.length}
            </span>
          )}
        </div>

        {/* Toolbar: Zoom In, Zoom Out, Reset, Close */}
        <div className="pdp-lightbox-toolbar">
          <button
            type="button"
            className="pdp-lightbox-btn"
            onClick={handleZoomOut}
            disabled={zoomLevel <= 1}
            title="Zoom Out (-)"
            aria-label="Zoom Out"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </button>

          <span className="pdp-lightbox-zoom-val">{Math.round(zoomLevel * 100)}%</span>

          <button
            type="button"
            className="pdp-lightbox-btn"
            onClick={handleZoomIn}
            disabled={zoomLevel >= 3}
            title="Zoom In (+)"
            aria-label="Zoom In"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="11" cy="11" r="8"/>
              <line x1="21" y1="21" x2="16.65" y2="16.65"/>
              <line x1="11" y1="8" x2="11" y2="14"/>
              <line x1="8" y1="11" x2="14" y2="11"/>
            </svg>
          </button>

          <button
            type="button"
            className="pdp-lightbox-btn"
            onClick={handleResetZoom}
            disabled={zoomLevel === 1 && panPosition.x === 0 && panPosition.y === 0}
            title="Reset Zoom (0)"
            aria-label="Reset Zoom"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
              <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/>
              <path d="M3 3v5h5"/>
            </svg>
          </button>

          <button
            type="button"
            className="pdp-lightbox-btn pdp-lightbox-btn-close"
            onClick={closeLightbox}
            title="Close (Esc)"
            aria-label="Close Lightbox"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
              <line x1="18" y1="6" x2="6" y2="18"/>
              <line x1="6" y1="6" x2="18" y2="18"/>
            </svg>
          </button>
        </div>
      </div>

      {/* Interactive Viewport */}
      <div
        className={`pdp-lightbox-viewport ${zoomLevel > 1 ? 'is-zoomed' : ''} ${isDragging ? 'is-dragging' : ''}`}
        onClick={(e) => {
          if (e.target === e.currentTarget) closeLightbox();
        }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
        onWheel={handleWheel}
      >
        {/* Nav Arrows */}
        {gallery.length > 1 && (
          <>
            <button
              type="button"
              className="pdp-lightbox-nav prev"
              onClick={(e) => {
                e.stopPropagation();
                handlePrevImage();
              }}
              aria-label="Previous image"
              title="Previous (Left arrow)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="15 18 9 12 15 6"/>
              </svg>
            </button>
            <button
              type="button"
              className="pdp-lightbox-nav next"
              onClick={(e) => {
                e.stopPropagation();
                handleNextImage();
              }}
              aria-label="Next image"
              title="Next (Right arrow)"
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round">
                <polyline points="9 18 15 12 9 6"/>
              </svg>
            </button>
          </>
        )}

        {/* Centered Scalable Image */}
        <div
          className="pdp-lightbox-img-wrap"
          style={{
            transform: `translate3d(${panPosition.x}px, ${panPosition.y}px, 0) scale(${zoomLevel})`
          }}
          onDoubleClick={handleDoubleClick}
        >
          <img
            src={activeImage}
            alt={productName}
            className="pdp-lightbox-img"
            draggable={false}
            onError={(e) => {
              e.currentTarget.onerror = null;
              e.currentTarget.src = '/assets/brand-logo.png';
            }}
          />
        </div>

        {zoomLevel > 1 && (
          <div className="pdp-lightbox-hint">
            Drag to explore &bull; Double-click or click Reset to restore
          </div>
        )}
      </div>

      {/* Bottom Thumbnails Strip */}
      {gallery.length > 1 && (
        <div className="pdp-lightbox-footer">
          <div className="pdp-lightbox-thumbs">
            {gallery.map((imgUrl, i) => (
              <button
                key={i}
                type="button"
                className={`pdp-lightbox-thumb ${activeImage === imgUrl ? 'is-active' : ''}`}
                onClick={() => {
                  setActiveImage(imgUrl);
                  handleResetZoom();
                }}
                aria-label={`View image ${i + 1}`}
              >
                <img
                  src={imgUrl}
                  alt={`${productName} thumbnail ${i + 1}`}
                  onError={(e) => {
                    e.currentTarget.onerror = null;
                    e.currentTarget.src = '/assets/brand-logo.png';
                  }}
                />
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export default ProductLightboxModal;
