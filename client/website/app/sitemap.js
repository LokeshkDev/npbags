import { getSiteBaseUrl } from '../lib/store-info';

export default function sitemap() {
  const baseUrl = getSiteBaseUrl().origin;
  const lastModified = new Date();

  const staticRoutes = [
    { path: '/', priority: 1.0, changeFrequency: 'daily' },
    { path: '/shop', priority: 0.9, changeFrequency: 'daily' },
    { path: '/categories', priority: 0.85, changeFrequency: 'weekly' },
    { path: '/womens', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/mens', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/kids', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/boys', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/girls', priority: 0.8, changeFrequency: 'weekly' },
    { path: '/about', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/blog', priority: 0.7, changeFrequency: 'weekly' },
    { path: '/shipping-delivery', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/returns-refunds', priority: 0.7, changeFrequency: 'monthly' },
    { path: '/faqs', priority: 0.75, changeFrequency: 'monthly' },
    { path: '/terms-and-conditions', priority: 0.5, changeFrequency: 'yearly' },
    { path: '/privacy-policy', priority: 0.5, changeFrequency: 'yearly' },
    { path: '/contact', priority: 0.8, changeFrequency: 'monthly' }
  ];

  return staticRoutes.map((route) => ({
    url: `${baseUrl}${route.path === '/' ? '' : route.path}`,
    lastModified,
    changeFrequency: route.changeFrequency,
    priority: route.priority
  }));
}
