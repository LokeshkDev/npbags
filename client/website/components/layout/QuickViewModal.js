'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { Icon } from '../common/Icons';
import { SmartImage } from '../common/SmartImage';
import { useQuickView } from '../../lib/quickview-context';
import { useCart } from '../../lib/cart-context';
import { useWishlist } from '../../lib/wishlist-context';
import {
  hasProductModelVariants,
  resolveVariantImage,
  getVariantDisplayLabel,
  getVariantSubLabel,
  getVariantPricing
} from '../../lib/variant-utils';

export function QuickViewModal() {
  const { selectedProduct: product, closeQuickView } = useQuickView();
  const { addToCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();

  const [activeImage, setActiveImage] = useState('');
  const [selectedVariantId, setSelectedVariantId] = useState(null);
  const [selectedColor, setSelectedColor] = useState('');
  const [selectedSize, setSelectedSize] = useState('');
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (product) {
      if (hasProductModelVariants(product)) {
        const initialVariant =
          product._preselectedVariant ||
          (product.variants || []).find(v => (Number(v.stock_quantity) || 0) > 0) ||
          (product.variants || [])[0];
        setSelectedVariantId(initialVariant?.id ?? null);
        setSelectedColor(initialVariant?.color_name || '');
        const vSize = initialVariant?.size_name ? initialVariant.size_name.trim() : '';
        setSelectedSize(vSize && !/^(standard|one size)$/i.test(vSize) ? vSize : '');
        setActiveImage(resolveVariantImage(initialVariant, product));
      } else {
        setSelectedVariantId(null);
        const firstColor = product.colors && product.colors[0];
        const firstColorImg = (firstColor && (firstColor.img || firstColor.image_url)) || null;
        const defaultImg = firstColorImg || product.primary_image || (product.gallery && product.gallery[0]) || (product.images && product.images[0]) || '';
        setActiveImage(defaultImg);
        setSelectedColor(firstColor ? firstColor.name : '');
        setSelectedSize(product.sizes && product.sizes[0] ? product.sizes[0] : 'Standard');
      }
      setQty(1);
    }
  }, [product]);

  // Deduplicate and combine primary image, variant color images, and gallery images (Called unconditionally before returns)
  const gallery = React.useMemo(() => {
    if (!product) return [];
    const list = [];
    const seen = new Set();

    const addImg = (url) => {
      if (url && typeof url === 'string' && url.trim() && !seen.has(url.trim())) {
        seen.add(url.trim());
        list.push(url.trim());
      }
    };

    if (product?.primary_image) addImg(product.primary_image);
    (product?.colors || []).forEach(c => addImg(c?.img || c?.image_url));
    (product?.variants || []).forEach(v => addImg(v?.image_url));
    (product?.gallery || []).forEach(addImg);
    (product?.images || []).forEach(addImg);
    (product?.images_detailed || []).forEach(i => addImg(i?.image_url));
    if (activeImage) addImg(activeImage);

    return list;
  }, [product, activeImage]);

  const inWish = isInWishlist(product?.id);

  if (!product) return null;

  const hasModels = hasProductModelVariants(product);

  const matchedVariant = hasModels
    ? (product.variants || []).find(v => String(v.id) === String(selectedVariantId)) || (product.variants || [])[0]
    : (product.variants || []).find(v => !selectedColor || String(v.color_name).toLowerCase() === String(selectedColor).toLowerCase());

  const { price, salePrice, mrp, hasSale, unitPrice: currentUnitPrice } = getVariantPricing(matchedVariant, product);

  const activeColorObj = (product.colors || []).find(c => c.name === selectedColor) || (product.colors && product.colors[0]);
  const currentStock = matchedVariant?.stock_quantity !== undefined && matchedVariant?.stock_quantity !== null
    ? Number(matchedVariant.stock_quantity)
    : (activeColorObj?.stock_quantity !== undefined
        ? activeColorObj.stock_quantity
        : (product.variants?.[0]?.stock_quantity !== undefined ? product.variants[0].stock_quantity : 50));
  const isOutOfStock = currentStock <= 0;

  const handleVariantSelect = (variant) => {
    if (!variant) return;
    setSelectedVariantId(variant.id);
    setSelectedColor(variant.color_name || '');
    const vSize = variant.size_name ? variant.size_name.trim() : '';
    setSelectedSize(vSize && !/^(standard|one size)$/i.test(vSize) ? vSize : '');
    const targetImg = resolveVariantImage(variant, product);
    if (targetImg) setActiveImage(targetImg);
    setQty(1);
  };

  const handleColorChange = (colorObj) => {
    if (!colorObj) return;
    const colorName = typeof colorObj === 'string' ? colorObj : colorObj.name;
    setSelectedColor(colorName);

    let targetImg = (typeof colorObj === 'object' && (colorObj.img || colorObj.image_url)) || null;

    if (!targetImg && product) {
      const c = (product.colors || []).find(col => (col.name || '').trim().toLowerCase() === (colorName || '').trim().toLowerCase());
      if (c && (c.img || c.image_url)) targetImg = c.img || c.image_url;

      if (!targetImg) {
        const v = (product.variants || []).find(variant => (variant.color_name || '').trim().toLowerCase() === (colorName || '').trim().toLowerCase() && variant.image_url);
        if (v && v.image_url) targetImg = v.image_url;
      }

      if (!targetImg) {
        const imgObj = (product.images_detailed || []).find(img => img.color_name && img.color_name.trim().toLowerCase() === (colorName || '').trim().toLowerCase());
        if (imgObj && imgObj.image_url) targetImg = imgObj.image_url;
      }

      if (!targetImg && product.colors) {
        const colIdx = product.colors.findIndex(col => (col.name || '').trim().toLowerCase() === (colorName || '').trim().toLowerCase());
        const gall = product.gallery || product.images || [];
        if (colIdx >= 0 && gall[colIdx]) {
          targetImg = gall[colIdx];
        }
      }
    }

    if (targetImg) {
      setActiveImage(targetImg);
    }
    setQty(1);
  };

  const handleThumbnailClick = (imgUrl) => {
    setActiveImage(imgUrl);
    if (!product) return;

    if (hasModels) {
      const matchedModelVariant = (product.variants || []).find(
        v => v.image_url === imgUrl || resolveVariantImage(v, product) === imgUrl
      );
      if (matchedModelVariant) {
        setSelectedVariantId(matchedModelVariant.id);
        setSelectedColor(matchedModelVariant.color_name || '');
        const vSize = matchedModelVariant.size_name ? matchedModelVariant.size_name.trim() : '';
        setSelectedSize(vSize && !/^(standard|one size)$/i.test(vSize) ? vSize : '');
        return;
      }
    }

    const matchedColor = (product.colors || []).find(c => (c.img === imgUrl || c.image_url === imgUrl));
    if (matchedColor && matchedColor.name) {
      setSelectedColor(matchedColor.name);
      return;
    }
    const matchedVariantByImg = (product.variants || []).find(v => v.image_url === imgUrl);
    if (matchedVariantByImg && matchedVariantByImg.color_name) {
      setSelectedColor(matchedVariantByImg.color_name);
      return;
    }
    const matchedDetail = (product.images_detailed || []).find(img => img.image_url === imgUrl && img.color_name);
    if (matchedDetail && matchedDetail.color_name) {
      setSelectedColor(matchedDetail.color_name);
      return;
    }
  };

  const handleAdd = () => {
    if (isOutOfStock) return;
    const modelName = matchedVariant?.model_name ? String(matchedVariant.model_name).trim() : '';
    const subLabel = matchedVariant ? getVariantSubLabel(matchedVariant) : '';
    const variantInfo = [modelName, subLabel].filter(Boolean).join(' · ')
      || [selectedColor && !/^standard$/i.test(selectedColor) ? selectedColor : null, selectedSize].filter(Boolean).join(' · ')
      || selectedColor
      || '';
    addToCart(
      { ...product, price, sale_price: salePrice, mrp },
      {
        qty,
        variant_id: matchedVariant?.id || null,
        model_name: modelName,
        sku: matchedVariant?.sku || '',
        variant_info: variantInfo,
        size: selectedSize,
        color: selectedColor,
        image: activeImage
      }
    );
    closeQuickView();
  };

  return (
    <>
      <div className="quickview-overlay is-open" onClick={closeQuickView} />
      <div className="quickview-dialog is-open" role="dialog" aria-modal="true" aria-label="Quick product preview">
        <div className="quickview-handle" aria-hidden="true" />
        <button
          className="quickview-close"
          onClick={closeQuickView}
          aria-label="Close quick view"
          title="Close"
        >
          <Icon name="close" size={20} />
        </button>

        <div className="quickview-body">
          <div className="qv-grid">
            <div className="qv-gallery">
              <div className="qv-image-main">
                <SmartImage
                  src={activeImage}
                  alt={product.name}
                  width={460}
                  height={460}
                  sizes="(max-width: 767px) 92vw, 440px"
                  quality={78}
                  priority
                />
              </div>
              {gallery.length > 1 && (
                <div className="qv-thumbs">
                  {gallery.map((imgUrl, i) => (
                    <button
                      key={i}
                      type="button"
                      className={`qv-thumb ${activeImage === imgUrl ? 'is-active' : ''}`}
                      onClick={() => handleThumbnailClick(imgUrl)}
                      aria-label={`View photo ${i + 1}`}
                    >
                      <SmartImage src={imgUrl} alt={`${product.name} preview ${i + 1}`} width={54} height={54} sizes="60px" quality={68} />
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="qv-details">
              <div className="qv-header">
                <div className="qv-eyebrow">{product.category_name || product.cat || 'NP Grand'}</div>
                <h2 className="qv-title">{product.name}</h2>
              </div>

              <div className="qv-rating">
                <div className="qv-stars">
                  {[...Array(5)].map((_, i) => (
                    <svg key={i} viewBox="0 0 24 24"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>
                  ))}
                </div>
                <span>{product.rating || '4.9'} ({product.reviewCount || product.reviews_count || 148} reviews)</span>
              </div>

              <div className="qv-price-wrap">
                <span className="qv-price">₹{currentUnitPrice.toFixed(2)}</span>
                {hasSale && <span className="qv-price-del">₹{price.toFixed(2)}</span>}
                {hasSale && <span className="qv-badge-sale">SAVE {Math.round(((price - salePrice) / price) * 100)}%</span>}
              </div>

              <p className="qv-description">{product.tagline || product.description || ''}</p>

              {hasModels ? (
                <div className="qv-option-group">
                  <div className="qv-option-label">
                    Model / Variant:{' '}
                    <span>
                      {getVariantDisplayLabel(matchedVariant)}
                      {getVariantSubLabel(matchedVariant) ? ` · ${getVariantSubLabel(matchedVariant)}` : ''}
                    </span>
                  </div>
                  <div className="qv-model-grid">
                    {(product.variants || []).map((v, vIdx) => {
                      const isSelected = String(v.id) === String(matchedVariant?.id);
                      const vImg = resolveVariantImage(v, product);
                      const vLabel = getVariantDisplayLabel(v, vIdx);
                      const vSub = getVariantSubLabel(v);
                      const vStock = Number(v.stock_quantity ?? 0);
                      return (
                        <button
                          key={v.id || vIdx}
                          type="button"
                          className={`qv-model-card ${isSelected ? 'is-active' : ''} ${vStock <= 0 ? 'is-oos' : ''}`}
                          onClick={() => handleVariantSelect(v)}
                          title={`${vLabel}${vSub ? ` (${vSub})` : ''}`}
                        >
                          <SmartImage
                            src={vImg}
                            alt={vLabel}
                            width={84}
                            height={84}
                            sizes="90px"
                            quality={68}
                          />
                          <span className="qv-model-card__name">{vLabel}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <>
                  {product.colors && product.colors.length > 0 && (
                    <div className="qv-option-group">
                      <div className="qv-option-label">
                        Colour: <span id="qv-active-color-txt">{selectedColor}</span>
                      </div>
                      <div className="qv-colors" id="qv-swatches">
                        {product.colors.map((c, i) => (
                          <button
                            key={c.name || i}
                            type="button"
                            className={`qv-color-swatch ${selectedColor === c.name ? 'is-active' : ''}`}
                            style={{ backgroundColor: c.hex }}
                            onClick={() => handleColorChange(c)}
                            aria-label={c.name}
                          />
                        ))}
                      </div>
                    </div>
                  )}

                  {product.sizes && product.sizes.length > 0 && (
                    <div className="qv-option-group">
                      <div className="qv-option-label">
                        Size: <span id="qv-active-size-txt">{selectedSize}</span>
                      </div>
                      <div className="qv-sizes" id="qv-size-chips">
                        {product.sizes.map((s, i) => (
                          <button
                            key={s || i}
                            type="button"
                            className={`qv-size-chip ${selectedSize === s ? 'is-active' : ''}`}
                            onClick={() => setSelectedSize(s)}
                          >
                            {s}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </>
              )}

              <div className="qv-stock-row">
                <span
                  className="qv-stock-dot"
                  style={{
                    backgroundColor: isOutOfStock ? '#ef4444' : currentStock <= 5 ? '#f59e0b' : '#10b981'
                  }}
                />
                <span style={{ color: isOutOfStock ? '#ef4444' : currentStock <= 5 ? '#b45309' : 'var(--muted)' }}>
                  {isOutOfStock
                    ? 'Out of stock'
                    : currentStock <= 5
                    ? `Only ${currentStock} left in stock!`
                    : `In stock (${currentStock} available)`}
                </span>
              </div>

              <div className="qv-actions-row">
                <div className="qv-qty">
                  <button type="button" onClick={() => setQty(q => Math.max(1, q - 1))} aria-label="Decrease quantity" disabled={isOutOfStock}>−</button>
                  <span id="qv-qty-txt">{isOutOfStock ? 0 : qty}</span>
                  <button type="button" onClick={() => setQty(q => Math.min(currentStock || 1, q + 1))} aria-label="Increase quantity" disabled={isOutOfStock || qty >= currentStock}>+</button>
                </div>
                <button
                  type="button"
                  className="btn qv-add-btn"
                  onClick={handleAdd}
                  id="qv-add-btn"
                  disabled={isOutOfStock}
                  style={isOutOfStock ? { opacity: 0.5, cursor: 'not-allowed' } : {}}
                >
                  {isOutOfStock ? 'Sold out' : 'Add to bag +'}
                </button>
              </div>

              <Link href={`/product/${product.slug || product.id}`} className="qv-pdp-link" onClick={closeQuickView}>
                <span>View full product details & reviews</span>
                <span aria-hidden="true">→</span>
              </Link>
            </div>
          </div>
        </div>
      </div>
    </>
  );
}

