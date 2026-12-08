import React from 'react';
import { DepartmentHub } from '../../components/department/DepartmentHub';
import { getDepartmentInitialData } from '../../lib/department-ssr';

export const revalidate = 60;

export const metadata = {
  title: "Women's Collection | NP Grand",
  description: "Explore handcrafted luxury handbags, shoulder totes, slim bags, evening clutches, and leather purses for women."
};

export default async function WomensPage() {
  const initialData = await getDepartmentInitialData('women');
  return (
    <DepartmentHub
      gender="women"
      title="Women's Collection"
      eyebrow="Curated For Her — AJIO Style"
      tagline="Handbags, Totes, Slim Shoulder Bags, Clutches, Purses & Elegant Everyday Carry."
      heroImage="https://images.unsplash.com/photo-1548036328-c9fa89d128fa?auto=format&fit=crop&w=1800&q=85"
      {...initialData}
    />
  );
}

