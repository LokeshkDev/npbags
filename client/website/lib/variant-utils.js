/**
 * Shared helpers for resolving product model/variant images, labels, and pricing
 * across PDP, QuickView, and ProductCard components.
 */

export function hasProductModelVariants(product) {
  return Boolean(
    product &&
      Array.isArray(product.variants) &&
      product.variants.some((v) => v && v.model_name && String(v.model_name).trim() !== '')
  );
}

export function resolveVariantImage(variant, product) {
  const fallback =
    product?.primary_image ||
    (product?.gallery && product.gallery[0]) ||
    (product?.images && product.images[0]) ||
    (product?.colors && (product.colors[0]?.img || product.colors[0]?.image_url)) ||
    product?.image ||
    '/assets/brand-logo.png';

  if (!variant) return fallback;

  if (variant.image_url && String(variant.image_url).trim() !== '') {
    return String(variant.image_url).trim();
  }

  const mName = variant.model_name ? String(variant.model_name).trim().toLowerCase() : '';
  const cName = variant.color_name ? String(variant.color_name).trim().toLowerCase() : '';

  if (Array.isArray(product?.images_detailed)) {
    const detailMatch = product.images_detailed.find((img) => {
      if (!img?.image_url || !img?.color_name) return false;
      const imgKey = String(img.color_name).trim().toLowerCase();
      if (mName && imgKey === mName) return true;
      if (cName && cName !== 'standard' && imgKey === cName) return true;
      return false;
    });
    if (detailMatch) return detailMatch.image_url;
  }

  if (cName && cName !== 'standard' && Array.isArray(product?.colors)) {
    const colorMatch = product.colors.find(
      (c) => c?.name && String(c.name).trim().toLowerCase() === cName && (c.img || c.image_url)
    );
    if (colorMatch) return colorMatch.img || colorMatch.image_url;
  }

  return fallback;
}

export function getVariantDisplayLabel(variant, idx = 0) {
  if (!variant) return `Model #${idx + 1}`;
  if (variant.model_name && String(variant.model_name).trim() !== '') {
    return String(variant.model_name).trim();
  }
  if (variant.color_name && !/^standard$/i.test(String(variant.color_name).trim())) {
    return String(variant.color_name).trim();
  }
  if (variant.size_name && !/^(standard|one size)$/i.test(String(variant.size_name).trim())) {
    return String(variant.size_name).trim();
  }
  return `Model #${idx + 1}`;
}

export function getVariantSubLabel(variant) {
  if (!variant) return '';
  const parts = [];
  const mName = variant.model_name ? String(variant.model_name).trim() : '';
  const cName = variant.color_name ? String(variant.color_name).trim() : '';
  const sName = variant.size_name ? String(variant.size_name).trim() : '';

  if (cName && !/^standard$/i.test(cName) && cName.toLowerCase() !== mName.toLowerCase()) {
    parts.push(cName);
  }
  if (sName && !/^(standard|one size)$/i.test(sName) && sName.toLowerCase() !== mName.toLowerCase()) {
    parts.push(sName);
  }
  return parts.join(' · ');
}

export function getVariantPricing(variant, product) {
  const rawPrice =
    variant?.price !== null && variant?.price !== undefined && Number(variant.price) > 0
      ? parseFloat(variant.price)
      : typeof product?.price === 'number'
      ? product.price
      : parseFloat(product?.price || 0);

  const rawSalePrice =
    variant?.sale_price !== null && variant?.sale_price !== undefined && Number(variant.sale_price) > 0
      ? parseFloat(variant.sale_price)
      : typeof product?.sale_price === 'number'
      ? product.sale_price
      : parseFloat(product?.sale_price || 0);

  const mrp =
    variant?.mrp !== null && variant?.mrp !== undefined && Number(variant.mrp) > 0
      ? parseFloat(variant.mrp)
      : typeof product?.mrp === 'number'
      ? product.mrp
      : parseFloat(product?.mrp || 0);

  const hasSale = rawSalePrice > 0 && rawSalePrice < rawPrice;
  const unitPrice = hasSale ? rawSalePrice : rawSalePrice > 0 && rawPrice === 0 ? rawSalePrice : rawPrice;

  return { price: rawPrice, salePrice: rawSalePrice, mrp, hasSale, unitPrice };
}

/**
 * Expands products that have model_name variants into individual card items
 * (one card per unique model_name, keeping multiple colors of that model as card swatches).
 * Products without model_name variants (e.g., color/size variants only) stay as a single card.
 */
export function expandProductsByModel(products = []) {
  if (!Array.isArray(products)) return [];
  const expanded = [];

  for (const p of products) {
    if (!p) continue;
    if (hasProductModelVariants(p)) {
      const variants = p.variants || [];
      const modelGroups = new Map();
      variants.forEach((v, vIdx) => {
        const rawModel = v?.model_name ? String(v.model_name).trim() : '';
        const groupKey = rawModel ? `m:${rawModel.toLowerCase()}` : `v:${v?.id ?? vIdx}`;
        if (!modelGroups.has(groupKey)) {
          modelGroups.set(groupKey, []);
        }
        modelGroups.get(groupKey).push({ v, vIdx });
      });

      const cleanTitle = String(p.name || '').trim();
      for (const group of modelGroups.values()) {
        const picked = group.find((entry) => (Number(entry.v?.stock_quantity) || 0) > 0) || group[0];
        const { v, vIdx } = picked;
        const vLabel = v?.model_name ? String(v.model_name).trim() : getVariantDisplayLabel(v, vIdx);
        const vImg = resolveVariantImage(v, p);
        const vPricing = getVariantPricing(v, p);
        expanded.push({
          ...p,
          _cardKey: `${p.id}__v_${v.id ?? vIdx}`,
          _preselectedVariant: v,
          _modelLabel: vLabel,
          _baseProductName: cleanTitle,
          name: vLabel ? `${cleanTitle} - ${vLabel}` : cleanTitle,
          primary_image: vImg,
          image: vImg,
          price: vPricing.price,
          sale_price: vPricing.salePrice,
          mrp: vPricing.mrp
        });
      }
    } else {
      expanded.push({
        ...p,
        _cardKey: p.id
      });
    }
  }

  return expanded;
}

const COLOR_HEX_FALLBACK = {
  black: '#111827',
  white: '#ffffff',
  ivory: '#faf7f0',
  cream: '#fef9c3',
  offwhite: '#f8fafc',
  beige: '#e5d3b3',
  nude: '#e0b899',
  tan: '#c69c6d',
  brown: '#7c4a2d',
  chocolate: '#4e2f20',
  camel: '#b88655',
  red: '#dc2626',
  crimson: '#b91c1c',
  maroon: '#7f1d1d',
  burgundy: '#6b1d2f',
  wine: '#722f37',
  pink: '#f472b6',
  blush: '#fbcfe8',
  rose: '#fb7185',
  rosegold: '#e0a899',
  peach: '#fdba74',
  coral: '#fb7185',
  orange: '#f97316',
  yellow: '#facc15',
  mustard: '#d97706',
  gold: '#d4af37',
  golden: '#d4af37',
  green: '#15803d',
  olive: '#4d7c0f',
  mint: '#6ee7b7',
  sage: '#84a98c',
  emerald: '#065935',
  teal: '#0d9488',
  blue: '#2563eb',
  skyblue: '#38bdf8',
  navy: '#1e3a8a',
  royalblue: '#1d4ed8',
  denim: '#3b82f6',
  purple: '#7c3aed',
  lavender: '#c4b5fd',
  violet: '#6d28d9',
  magenta: '#db2777',
  grey: '#9ca3af',
  gray: '#9ca3af',
  charcoal: '#374151',
  silver: '#d1d5db'
};

export function resolveColorHex(colorName, explicitHex) {
  const nameKey = String(colorName || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
  const hex = String(explicitHex || '').trim();
  const isDefaultBlack = !hex || hex.toLowerCase() === '#000000' || hex.toLowerCase() === '#111827';
  if (nameKey && nameKey !== 'black' && isDefaultBlack && COLOR_HEX_FALLBACK[nameKey]) {
    return COLOR_HEX_FALLBACK[nameKey];
  }
  return hex || '#111827';
}

function isGenericStandardLabel(val) {
  const s = String(val || '').trim().toLowerCase();
  return !s || s === 'standard' || s === 'one size' || s === 'default';
}

/**
 * Build display swatches (colors, variant thumbnails, or size/label pills) for a ProductCard.
 * Returns { swatches, mode } where swatches share a uniform shape:
 * { key, label, shortLabel, hex, image, explicitImage, hasColor, variantId, variant, colorName, sizeName, modelName }
 */
export function getProductCardSwatches(product) {
  if (!product) return { swatches: [], mode: 'none' };

  const preselected = product._preselectedVariant || null;
  const allVariants = Array.isArray(product.variants) ? product.variants.filter(Boolean) : [];
  const rawColors = Array.isArray(product.colors) ? product.colors.filter(Boolean) : [];

  // When a card is already expanded per model_name, scope to sibling variants of that same model
  const baseModelKey = preselected?.model_name ? String(preselected.model_name).trim().toLowerCase() : '';
  const scopedVariants = preselected
    ? (baseModelKey
        ? allVariants.filter((v) => String(v.model_name || '').trim().toLowerCase() === baseModelKey)
        : [preselected])
    : allVariants;

  const swatches = [];
  const seenKeys = new Set();

  if (scopedVariants.length > 0) {
    for (let idx = 0; idx < scopedVariants.length; idx += 1) {
      const v = scopedVariants[idx];
      const modelName = !isGenericStandardLabel(v.model_name) ? String(v.model_name).trim() : '';
      const colorName = !isGenericStandardLabel(v.color_name) ? String(v.color_name).trim() : '';
      const sizeName = !isGenericStandardLabel(v.size_name) ? String(v.size_name).trim() : '';
      const explicitImg = v.image_url && String(v.image_url).trim() ? String(v.image_url).trim() : '';

      // Group by the clearest shopper-facing axis on the card
      const dedupeKey = modelName
        ? `m:${modelName.toLowerCase()}|c:${colorName.toLowerCase()}`
        : colorName
          ? `c:${colorName.toLowerCase()}`
          : sizeName
            ? `s:${sizeName.toLowerCase()}`
            : explicitImg
              ? `i:${explicitImg}`
              : `v:${v.id ?? idx}`;

      if (seenKeys.has(dedupeKey)) continue;
      seenKeys.add(dedupeKey);

      const label = [modelName, colorName, sizeName].filter(Boolean).join(' · ') || `Option ${idx + 1}`;
      const shortLabel = (sizeName || modelName || colorName || `#${idx + 1}`).slice(0, 6);
      const isColorOrModel = Boolean(colorName || modelName);
      const positionalGalleryImg =
        !explicitImg && isColorOrModel && Array.isArray(product.images) && product.images.length > 1 && idx < product.images.length
          ? product.images[idx]
          : '';
      const resolvedImg = explicitImg || positionalGalleryImg || resolveVariantImage(v, product);
      const displayThumbImg = explicitImg || (modelName && positionalGalleryImg ? positionalGalleryImg : '');

      swatches.push({
        key: String(v.id ?? dedupeKey),
        label,
        shortLabel,
        hasColor: Boolean(colorName),
        colorName: colorName || v.color_name || '',
        sizeName,
        modelName,
        hex: colorName ? resolveColorHex(colorName, v.color_hex) : '',
        explicitImage: displayThumbImg,
        image: resolvedImg,
        variantId: v.id ?? null,
        variant: v
      });
    }
  }

  // Fallback to product.colors when variants lacked non-generic options or weren't populated
  if (swatches.length <= 1 && !preselected && rawColors.length > 0) {
    const colorSwatches = [];
    const seenColors = new Set();
    for (let idx = 0; idx < rawColors.length; idx += 1) {
      const c = rawColors[idx];
      const cName = !isGenericStandardLabel(c.name) ? String(c.name).trim() : '';
      const explicitImg = c.img || c.image_url || '';
      if (!cName && !explicitImg) continue;
      const key = (cName || explicitImg).toLowerCase();
      if (seenColors.has(key)) continue;
      seenColors.add(key);

      const matchedVariant =
        allVariants.find((v) => cName && String(v.color_name || '').trim().toLowerCase() === cName.toLowerCase()) ||
        null;

      colorSwatches.push({
        key: `color-${key}`,
        label: cName || `Color ${idx + 1}`,
        shortLabel: (cName || `#${idx + 1}`).slice(0, 6),
        hasColor: Boolean(cName || c.hex),
        colorName: cName || c.name || '',
        sizeName: '',
        modelName: matchedVariant?.model_name || '',
        hex: resolveColorHex(cName, c.hex),
        explicitImage: matchedVariant?.image_url || (c.img && c.img !== product.primary_image ? c.img : ''),
        image: explicitImg || resolveVariantImage(matchedVariant, product),
        variantId: matchedVariant?.id ?? null,
        variant: matchedVariant
      });
    }
    if (colorSwatches.length > swatches.length) {
      return { swatches: colorSwatches, mode: 'swatch' };
    }
  }

  // Only show swatch row when there is more than 1 selectable color/variant OR at least 1 named color
  const hasRealColor = swatches.some((s) => s.hasColor);
  if (swatches.length < 2 && !hasRealColor) {
    return { swatches: [], mode: 'none' };
  }

  return { swatches, mode: 'swatch' };
}

/**
 * Build SEO-friendly product detail href carrying the active model, color, or variant param.
 */
export function resolveProductCardDetailHref(product, activeSwatch, activeVariant) {
  const baseHref = `/product/${product?.slug || product?.id}`;
  if (activeSwatch?.modelName) {
    return `${baseHref}?model=${encodeURIComponent(activeSwatch.modelName)}`;
  }
  if (activeVariant?.model_name) {
    return `${baseHref}?model=${encodeURIComponent(activeVariant.model_name)}`;
  }
  if (activeSwatch?.hasColor && activeSwatch?.colorName) {
    return `${baseHref}?color=${encodeURIComponent(activeSwatch.colorName)}`;
  }
  if (activeVariant?.id) {
    return `${baseHref}?variant=${encodeURIComponent(activeVariant.id)}`;
  }
  return baseHref;
}

/**
 * Check whether the product's active swatch/variant selection is already present in the cart.
 */
export function isCardSelectionInCart(cart, productId, { variantId = null, modelName = '', colorVal = '', sizeVal = '' } = {}) {
  if (!Array.isArray(cart) || cart.length === 0) return false;
  return cart.some((item) => {
    if (String(item.id) !== String(productId)) return false;
    if (variantId || item.variant_id) {
      return String(item.variant_id || '') === String(variantId || '');
    }
    return (
      String(item.model_name || '').toLowerCase() === String(modelName || '').toLowerCase() &&
      String(item.color || '').toLowerCase() === String(colorVal || '').toLowerCase() &&
      String(item.size || '').toLowerCase() === String(sizeVal || '').toLowerCase()
    );
  });
}
