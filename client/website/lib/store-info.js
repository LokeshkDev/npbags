const RAW_SITE_URL = process.env.NEXT_PUBLIC_SITE_URL || 'https://npgrandshopping.com';

export function getSiteBaseUrl() {
  try {
    return new URL(RAW_SITE_URL);
  } catch {
    return new URL('https://npgrandshopping.com');
  }
}

export const STORE_INFO = {
  brandName: 'NP Grand Shopping',
  shortName: 'NP Grand',
  phone: '+91 98765 43210',
  email: 'support@npgrandshopping.com',
  hours: 'Mon - Sat, 9:00 AM - 6:00 PM',
  address: 'Near Bus Stand, Thiruvallur & Manali',
  branches: [
    {
      name: 'Thiruvallur Showroom',
      address: 'Near Bus Stand, Thiruvallur, Tamil Nadu, India'
    },
    {
      name: 'Manali Showroom',
      address: 'Near Bus Stand, Manali, Chennai, Tamil Nadu, India'
    }
  ]
};

const LEGACY_PLACEHOLDER_ADDRESSES = new Set([
  'ambattur, chennai - 600053, tamil nadu, india',
  'plot 42, creative district, indiranagar, bengaluru, ka, india',
  'plot 42, design district, bengaluru, india'
]);

/**
 * Resolve display address from CMS data while upgrading legacy seeded placeholders
 * to the current Thiruvallur & Manali store address.
 */
export function resolveStoreAddress(rawAddress) {
  const trimmed = String(rawAddress || '').trim();
  if (!trimmed || LEGACY_PLACEHOLDER_ADDRESSES.has(trimmed.toLowerCase())) {
    return STORE_INFO.address;
  }
  return trimmed;
}

export const CUSTOMER_CARE_LINKS = [
  { href: '/shipping-delivery', label: 'Shipping & Delivery' },
  { href: '/returns-refunds', label: 'Returns & Refunds' },
  { href: '/faqs', label: 'FAQs' },
  { href: '/terms-and-conditions', label: 'Terms & Conditions' },
  { href: '/privacy-policy', label: 'Privacy Policy' },
  { href: '/contact', label: 'Contact Us' }
];

export function buildSeoMetadata({ title, description, path, keywords = [] }) {
  const fullTitle = `${title} | ${STORE_INFO.brandName}`;
  return {
    title: fullTitle,
    description,
    ...(keywords.length > 0 ? { keywords } : {}),
    alternates: { canonical: path },
    openGraph: {
      title: fullTitle,
      description,
      url: path,
      siteName: STORE_INFO.brandName,
      locale: 'en_IN',
      type: 'website'
    },
    robots: {
      index: true,
      follow: true
    }
  };
}
