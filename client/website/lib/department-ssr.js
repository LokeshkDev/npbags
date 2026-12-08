import { getCMSSections, getCategories, getProducts } from './api';

export async function getDepartmentInitialData(gender, searchParams = {}) {
  const selectedCategorySlug = typeof searchParams?.category === 'string' ? searchParams.category : '';

  const [catsData, sections, prodsData] = await Promise.all([
    getCategories({ gender }),
    getCMSSections(),
    selectedCategorySlug
      ? getProducts({ category: selectedCategorySlug, gender, view: 'summary', limit: 250 })
      : Promise.resolve(null)
  ]);

  let initialPageBannerData = null;
  if (sections && typeof sections === 'object') {
    const pb = Array.isArray(sections)
      ? sections.find((s) => s.section_key === 'page_banners')
      : sections.page_banners;
    const pbContent = pb?.content || pb || {};
    const deptKey =
      gender === 'women'
        ? 'womens'
        : gender === 'men'
          ? 'mens'
          : gender === 'boys'
            ? 'boys'
            : gender === 'girls'
              ? 'girls'
              : 'kids';
    if (pbContent[deptKey]) {
      initialPageBannerData = pbContent[deptKey];
    }
  }

  return {
    initialCategories: Array.isArray(catsData) ? catsData : [],
    initialPageBannerData,
    initialProducts: Array.isArray(prodsData?.products) ? prodsData.products : []
  };
}
