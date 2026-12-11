'use client';

import React, { useState, useEffect } from 'react';
import Image from 'next/image';

const OPTIMIZABLE_HOSTS = new Set([
  'pub-0ab0409617d644dc89e6a794ae514f56.r2.dev',
  'images.unsplash.com',
  'api.npgrandshopping.com',
  'localhost',
  '127.0.0.1'
]);

function canOptimizeWithNextImage(src) {
  if (!src || typeof src !== 'string') return false;
  const trimmed = src.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return false;
  if (/\.svg(\?.*)?$/i.test(trimmed)) return false;
  if (trimmed.startsWith('/')) return true;
  try {
    const parsed = new URL(trimmed);
    return (parsed.protocol === 'https:' || parsed.protocol === 'http:') && OPTIMIZABLE_HOSTS.has(parsed.hostname);
  } catch (_) {
    return false;
  }
}

export function SmartImage({
  src,
  fallbackSrc = '/assets/brand-logo.png',
  alt = '',
  width,
  height,
  fill = false,
  sizes,
  quality = 74,
  priority = false,
  className,
  style,
  loading,
  fetchPriority,
  decoding = 'async',
  draggable,
  onError
}) {
  const [failedSrc, setFailedSrc] = useState('');

  useEffect(() => {
    setFailedSrc('');
  }, [src]);

  const resolvedSrc = failedSrc && failedSrc === src ? fallbackSrc : (src || fallbackSrc);

  const handleError = (e) => {
    if (fallbackSrc && resolvedSrc !== fallbackSrc) {
      setFailedSrc(src || '');
    }
    if (typeof onError === 'function') {
      onError(e);
    }
  };

  if (canOptimizeWithNextImage(resolvedSrc)) {
    return (
      <Image
        src={resolvedSrc}
        alt={alt}
        {...(fill ? { fill: true } : { width: width || 400, height: height || 400 })}
        sizes={sizes || (fill ? '100vw' : '(max-width: 767px) 50vw, 25vw')}
        quality={quality}
        priority={priority}
        loading={priority ? undefined : (loading || 'lazy')}
        className={className}
        style={style}
        draggable={draggable}
        onError={handleError}
      />
    );
  }

  return (
    <img
      src={resolvedSrc}
      alt={alt}
      width={fill ? undefined : width}
      height={fill ? undefined : height}
      loading={priority ? 'eager' : (loading || 'lazy')}
      fetchPriority={priority ? 'high' : fetchPriority}
      decoding={decoding}
      className={className}
      style={style}
      draggable={draggable}
      onError={handleError}
    />
  );
}

export default SmartImage;
