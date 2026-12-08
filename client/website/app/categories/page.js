import React from 'react';
import CategoriesClient from '../../components/categories/CategoriesClient';
import { getCategories, getProducts } from '../../lib/api';

export const revalidate = 120;

export default async function CategoriesPage() {
  const [catsData, prodsData] = await Promise.all([
    getCategories(),
    getProducts({ limit: 500, view: 'summary' })
  ]);

  return (
    <CategoriesClient
      initialCategories={Array.isArray(catsData) ? catsData : []}
      initialProducts={Array.isArray(prodsData?.products) ? prodsData.products : []}
    />
  );
}
