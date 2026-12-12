'use client';

import React, { useState, useEffect, useMemo, memo } from 'react';
import Link from 'next/link';
import { SmartImage } from '../common/SmartImage';
import { useCart } from '../../lib/cart-context';
import { useWishlist } from '../../lib/wishlist-context';
import { useQuickView } from '../../lib/quickview-context';
import {
  resolveVariantImage,
  getVariantSubLabel,
  getVariantPricing,
  getProductCardSwatches,
  resolveProductCardDetailHref,
  isCardSelectionInCart
} from '../../lib/variant-utils';

const formatCardPrice = (num) => {
  const n = Number(num || 0);
  return Number.isInteger(n) ? String(n) : n.toFixed(2);
};

export const ProductCard = memo(function ProductCard({
  product,
  index = 0,
  showRating = true,
  isShop = false,
  fullImage = false
}) {
  const { cart, addToCart, openCart } = useCart();
  const { toggleWishlist, isInWishlist } = useWishlist();
  const { openQuickView } = useQuickView();
  const [hydrated, setHydrated] = useState(false);

  useEffect(() => {
    setHydrated(true);
  }, []);

  const preselected = product._preselectedVariant || null;
  const { swatches } = useMemo(() => getProductCardSwatches(product), [product]);

  const defaultSwatch = useMemo(() => {
    if (preselected) {
      const preMatch = swatches.find((s) => String(s.variantId) === String(preselected.id));
      if (preMatch) return preMatch;
    }
    return swatches.find((s) => Number(s.variant?.stock_quantity ?? 1) > 0) || swatches[0] || null;
  }, [swatches, preselected]);

  const [selectedSwatchKey, setSelectedSwatchKey] = useState(defaultSwatch?.key ?? null);
  const [hasInteracted, setHasInteracted] = useState(false);

  useEffect(() => {
    setSelectedSwatchKey(defaultSwatch?.key ?? null);
    setHasInteracted(false);
  }, [product?.id, defaultSwatch?.key]);

  const activeSwatch = swatches.find((s) => s.key === selectedSwatchKey) || defaultSwatch;
  const activeVariant = activeSwatch?.variant || preselected || null;

  const detailHref = resolveProductCardDetailHref(product, activeSwatch, activeVariant);
  const mainImg = activeSwatch?.explicitImage || activeSwatch?.image || resolveVariantImage(activeVariant, product);
  const { price, salePrice, mrp, hasSale, unitPrice } = getVariantPricing(activeVariant, product);

  const strikePrice = hasSale && price > unitPrice ? price : mrp > unitPrice ? mrp : 0;
  const hasStrikeOffer = strikePrice > unitPrice;

  const inWish = isInWishlist(product.id);
  const ratingVal = product.rating ? Number(product.rating).toFixed(1) : '4.8';
  const visibleSwatches = swatches.slice(0, 4);
  const extraSwatchCount = Math.max(0, swatches.length - visibleSwatches.length);

  const selectedModelName = activeVariant?.model_name
    ? String(activeVariant.model_name).trim()
    : activeSwatch?.modelName || '';
  const selectedColorVal =
    activeSwatch?.colorName ||
    activeVariant?.color_name ||
    (product.colors && product.colors[0]?.name) ||
    '';
  const selectedSizeVal =
    activeSwatch?.sizeName ||
    (activeVariant?.size_name && !/^(standard|one size)$/i.test(activeVariant.size_name)
      ? activeVariant.size_name
      : '') ||
    (product.sizes && product.sizes[0]) ||
    '';
  const selectedVariantId = activeVariant?.id ?? null;

  const isInCart = useMemo(() => {
    if (!hydrated) return false;
    return isCardSelectionInCart(cart, product.id, {
      variantId: selectedVariantId,
      modelName: selectedModelName,
      colorVal: selectedColorVal,
      sizeVal: selectedSizeVal
    });
  }, [hydrated, cart, product.id, selectedVariantId, selectedModelName, selectedColorVal, selectedSizeVal]);

  const openSelectedQuickView = (e) => {
    e.preventDefault();
    e.stopPropagation();
    openQuickView({
      ...product,
      ...(activeVariant ? { _preselectedVariant: activeVariant } : {}),
      ...(activeSwatch?.colorName ? { _initialColor: activeSwatch.colorName } : {}),
      ...(activeSwatch?.sizeName ? { _initialSize: activeSwatch.sizeName } : {})
    });
  };

  return (
    <article
      className={`product-card ${isShop ? 'product-card--shop' : ''}`}
      data-product-id={product.id}
      data-index={index}
    >
      {/* Wishlist Button */}
      <button
        type="button"
        className={`wishlist-btn ${inWish ? 'is-active' : ''}`}
        aria-label={inWish ? `Remove ${product.name} from wishlist` : `Add ${product.name} to wishlist`}
        title={inWish ? 'Remove from wishlist' : 'Add to wishlist'}
        suppressHydrationWarning
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          toggleWishlist(product);
        }}
      >
        <svg viewBox="0 0 24 24" width="16" height="16" fill={inWish ? '#c8102e' : 'none'} stroke={inWish ? '#c8102e' : '#111827'} strokeWidth="1.8">
          <path d="M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z" />
        </svg>
      </button>

      {/* Quick View Button */}
      <button
        type="button"
        className="quickview-btn"
        aria-label={`Quick view ${product.name}`}
        title="Quick view"
        onClick={openSelectedQuickView}
      >
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2">
          <path d="M2 12C2 12 5 5 12 5C19 5 22 12 22 12C22 12 19 19 12 19C5 19 2 12 2 12Z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      </button>

      {/* Product Media */}
      <div
        className="product-media"
        style={!isShop && fullImage ? { background: '#ffffff', padding: '6px' } : undefined}
      >
        <Link href={detailHref} className="product-card__img-link" aria-label={`View details for ${product.name}`}>
          {mainImg ? (
            <SmartImage
              src={mainImg}
              alt={activeSwatch?.label ? `${product.name} - ${activeSwatch.label}` : product.name}
              width={360}
              height={360}
              sizes="(max-width: 767px) 46vw, 24vw"
              quality={74}
              loading={hasInteracted ? 'eager' : undefined}
              style={!isShop && fullImage ? { objectFit: 'contain', width: '100%', height: '100%' } : undefined}
            />
          ) : (
            <div style={{ width: '100%', height: '100%', background: '#f5f5f5' }} />
          )}
        </Link>
        {product.badge && <span className="product-badge">{product.badge}</span>}
      </div>

      {/* Product Info */}
      <div className="product-info">
        <h3 className="product-title">
          <Link href={detailHref}>{product.name}</Link>
        </h3>

        <div className="product-price">
          <span className="product-price__current">₹{formatCardPrice(unitPrice)}</span>
          {hasStrikeOffer && (
            <del className="product-price__strike">₹{formatCardPrice(strikePrice)}</del>
          )}
        </div>

        {/* Circular Color & Variant Swatches */}
        {visibleSwatches.length > 0 && (
          <div className="product-card__swatches" role="group" aria-label="Available colors and variants">
            {visibleSwatches.map((swatch) => {
              const isSelected = activeSwatch?.key === swatch.key;
              const isImageSwatch = Boolean(swatch.explicitImage);
              const isColorDot = !isImageSwatch && swatch.hasColor;

              return (
                <button
                  key={swatch.key}
                  type="button"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setSelectedSwatchKey(swatch.key);
                    setHasInteracted(true);
                  }}
                  title={swatch.label}
                  aria-label={`Select ${swatch.label}`}
                  aria-pressed={isSelected}
                  className={[
                    'product-card__swatch',
                    isImageSwatch ? 'product-card__swatch--img' : isColorDot ? 'product-card__swatch--color' : 'product-card__swatch--label',
                    isSelected ? 'is-active' : ''
                  ].join(' ')}
                  style={isColorDot ? { backgroundColor: swatch.hex } : undefined}
                >
                  {isImageSwatch ? (
                    <SmartImage
                      src={swatch.explicitImage}
                      alt={swatch.label}
                      width={24}
                      height={24}
                      sizes="24px"
                      quality={65}
                    />
                  ) : !isColorDot ? (
                    <span>{swatch.shortLabel}</span>
                  ) : null}
                </button>
              );
            })}
            {extraSwatchCount > 0 && (
              <button
                type="button"
                className="product-card__swatch product-card__swatch-more"
                aria-label={`View ${extraSwatchCount} more options for ${product.name}`}
                title={`+${extraSwatchCount} more variants`}
                onClick={openSelectedQuickView}
              >
                +{extraSwatchCount}
              </button>
            )}
          </div>
        )}

        {/* Product Rating (Hidden on Shop pages) */}
        {showRating && (
          <div className="product-rating">
            <span className="rating-stars">★★★★★</span>
            <span className="rating-reviews">({ratingVal})</span>
          </div>
        )}

        {isInCart ? (
          <button
            type="button"
            className="added-in-cart-pill"
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              openCart();
            }}
            aria-label={`${product.name} added in cart`}
          >
            <svg
              className="added-in-cart-check"
              viewBox="0 0 24 24"
              width="15"
              height="15"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <polyline points="20 6 9 17 4 12" />
            </svg>
            <span>Added in Cart</span>
          </button>
        ) : (
          <button
            type="button"
            className="add-cart-btn"
            onClick={() => {
              if (activeVariant || activeSwatch) {
                const subLabel = activeVariant ? getVariantSubLabel(activeVariant) : activeSwatch?.label || '';
                const variantInfo =
                  [selectedModelName, subLabel].filter(Boolean).join(' · ') ||
                  selectedColorVal ||
                  selectedSizeVal ||
                  '';
                addToCart(
                  { ...product, name: product._baseProductName || product.name, price, sale_price: salePrice, mrp },
                  {
                    qty: 1,
                    ...(selectedVariantId ? { variant_id: selectedVariantId } : {}),
                    model_name: selectedModelName,
                    sku: activeVariant?.sku || '',
                    variant_info: variantInfo,
                    color: selectedColorVal,
                    size: selectedSizeVal,
                    image: mainImg
                  }
                );
              } else {
                addToCart(product, { qty: 1, image: mainImg });
              }
            }}
          >
            Add to Cart
          </button>
        )}
      </div>
    </article>
  );
});
