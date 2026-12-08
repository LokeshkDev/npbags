import React from 'react';
import ShopClient from '../../components/shop/ShopClient';
import { getBanners, getCMSSections, getCategories, getProducts } from '../../lib/api';

export const revalidate = 60;

export default async function ShopPage() {
  const [prodRes, catsRes, bannersRes, sectionsRes] = await Promise.allSettled([
    getProducts({ limit: 500, view: 'summary' }),
    getCategories(),
    getBanners(),
    getCMSSections()
  ]);

  const initialProducts =
    prodRes.status === 'fulfilled' && Array.isArray(prodRes.value?.products)
      ? prodRes.value.products
      : [];
  const initialCategories =
    catsRes.status === 'fulfilled' && Array.isArray(catsRes.value)
      ? catsRes.value
      : [];
  const initialBanners =
    bannersRes.status === 'fulfilled' && Array.isArray(bannersRes.value)
      ? bannersRes.value
      : [];

  let initialPageBannerData = null;
  if (sectionsRes.status === 'fulfilled' && sectionsRes.value) {
    const sections = sectionsRes.value;
    const pb = Array.isArray(sections)
      ? sections.find((s) => s.section_key === 'page_banners')
      : sections.page_banners;
    const pbContent = pb?.content || pb || {};
    if (pbContent.shop) {
      initialPageBannerData = pbContent.shop;
    }
  }

  return (
    <ShopClient
      initialProducts={initialProducts}
      initialCategories={initialCategories}
      initialBanners={initialBanners}
      initialPageBannerData={initialPageBannerData}
    />
  );
}
