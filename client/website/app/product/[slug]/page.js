import React from 'react';
import ProductDetailClient from '../../../components/product/ProductDetailClient';
import { getProductByIdOrSlug } from '../../../lib/api';

export const revalidate = 60;

export async function generateMetadata({ params }) {
  const product = await getProductByIdOrSlug(params.slug);
  if (!product) {
    return { title: 'Product Details | NP Grand Shopping' };
  }
  return {
    title: product.seo_title || `${product.name} | NP Grand Shopping`,
    description: product.seo_description || product.description || `Shop ${product.name} at NP Grand Shopping.`,
    keywords: product.seo_keywords || undefined
  };
}

export default async function ProductDetailPage({ params }) {
  const product = await getProductByIdOrSlug(params.slug);

  return (
    <ProductDetailClient
      slug={params.slug}
      initialProduct={product || null}
    />
  );
}
