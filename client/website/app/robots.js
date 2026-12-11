import { getSiteBaseUrl } from '../lib/store-info';

export default function robots() {
  const baseUrl = getSiteBaseUrl().origin;
  return {
    rules: [
      {
        userAgent: '*',
        allow: '/',
        disallow: ['/account', '/checkout', '/profile', '/order-success', '/order-failed', '/api/']
      }
    ],
    sitemap: `${baseUrl}/sitemap.xml`
  };
}
