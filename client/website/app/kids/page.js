import React from 'react';
import { DepartmentHub } from '../../components/department/DepartmentHub';
import { getDepartmentInitialData } from '../../lib/department-ssr';

export const revalidate = 60;

export const metadata = {
  title: "Kids' Collection | NP Grand",
  description: "Explore children's ergonomic school backpacks, lunch totes, coin pouches, and fun accessories."
};

export default async function KidsPage() {
  const initialData = await getDepartmentInitialData('kids');
  return (
    <DepartmentHub
      gender="kids"
      title="Kids' Collection"
      eyebrow="Designed For Little Explorers — AJIO Style"
      tagline="School Backpacks, Mini Lunch Bags, Colorful Coin Pouches & Everyday Charms."
      heroImage="https://images.unsplash.com/photo-1576053139778-7e32f2ae3cfd?auto=format&fit=crop&w=1800&q=85"
      {...initialData}
    />
  );
}

