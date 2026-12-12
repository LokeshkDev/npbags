'use client';

import React, { useMemo, useRef, useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { ProductCard } from '../product/ProductCard';
import { expandProductsByModel } from '../../lib/variant-utils';

export function BestSellingSection({ data, products: apiProducts = [] }) {
  if (data && data.is_visible === false) return null;

  const products = useMemo(() => {
    if (!Array.isArray(apiProducts) || apiProducts.length === 0) return [];
    return expandProductsByModel(apiProducts).slice(0, 16);
  }, [apiProducts]);

  const trackRef = useRef(null);
  const [canPrev, setCanPrev] = useState(false);
  const [canNext, setCanNext] = useState(false);
  const [activeSlide, setActiveSlide] = useState(0);
  const [totalSlides, setTotalSlides] = useState(1);

  const syncCarouselState = useCallback(() => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const left = el.scrollLeft;
    setCanPrev(left > 6);
    setCanNext(left < maxScroll - 6);

    const viewWidth = el.clientWidth || 1;
    const pages = Math.max(1, Math.ceil(el.scrollWidth / viewWidth));
    setTotalSlides(pages);
    const currentIdx = maxScroll <= 4 ? 0 : Math.min(pages - 1, Math.round((left / maxScroll) * (pages - 1)));
    setActiveSlide(currentIdx);
  }, []);

  useEffect(() => {
    syncCarouselState();
    const onResize = () => syncCarouselState();
    window.addEventListener('resize', onResize, { passive: true });
    return () => window.removeEventListener('resize', onResize);
  }, [products.length, syncCarouselState]);

  const scrollByStep = (direction) => {
    const el = trackRef.current;
    if (!el) return;
    const step = Math.max(240, Math.round(el.clientWidth * 0.85));
    el.scrollBy({ left: direction * step, behavior: 'smooth' });
  };

  const scrollToSlide = (idx) => {
    const el = trackRef.current;
    if (!el) return;
    const maxScroll = Math.max(0, el.scrollWidth - el.clientWidth);
    const target = totalSlides <= 1 ? 0 : (idx / (totalSlides - 1)) * maxScroll;
    el.scrollTo({ left: target, behavior: 'smooth' });
  };

  if (products.length === 0) return null;

  return (
    <section className="bestsellers-section" aria-label="Best Sellers">
      <div className="container">
        <div className="bestsellers-header">
          <div>
            <h2 className="bestsellers-title">
              <span className="title-green">Best</span> <span className="title-red">Sellers</span>
            </h2>
            <p className="bestsellers-sub">Our most loved products</p>
          </div>

          <div className="bestsellers-header-actions">
            <div className="bestsellers-nav-controls" aria-label="Carousel controls">
              <button
                type="button"
                className="bestsellers-nav-btn"
                onClick={() => scrollByStep(-1)}
                disabled={!canPrev}
                aria-label="Previous best sellers"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="15 18 9 12 15 6" />
                </svg>
              </button>
              <button
                type="button"
                className="bestsellers-nav-btn"
                onClick={() => scrollByStep(1)}
                disabled={!canNext}
                aria-label="Next best sellers"
              >
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <polyline points="9 18 15 12 9 6" />
                </svg>
              </button>
            </div>

            <Link href="/shop?filter=best-selling" className="bestsellers-view-btn">
              <span>View All</span>
              <span aria-hidden="true">&rarr;</span>
            </Link>
          </div>
        </div>

        <div className="bestsellers-carousel-wrap">
          <div
            ref={trackRef}
            className="bestsellers-carousel-track"
            onScroll={syncCarouselState}
          >
            {products.map((product, idx) => (
              <ProductCard
                key={product._cardKey || product.id}
                product={product}
                index={idx}
                showRating={true}
                fullImage={false}
              />
            ))}
          </div>
        </div>

        {totalSlides > 1 && (
          <div className="bestsellers-carousel-dots" aria-label="Carousel pagination">
            {Array.from({ length: totalSlides }).map((_, idx) => (
              <button
                key={idx}
                type="button"
                className={`bestsellers-dot ${activeSlide === idx ? 'is-active' : ''}`}
                aria-label={`Show best sellers group ${idx + 1}`}
                aria-pressed={activeSlide === idx}
                onClick={() => scrollToSlide(idx)}
              />
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export default BestSellingSection;
