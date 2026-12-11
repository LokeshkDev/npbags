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
  phone: '+91 94801 73737',
  whatsappNumber: '919480173737',
  whatsappUrl: 'https://wa.me/919480173737',
  email: 'support@npgrandshopping.com',
  hours: '9:30 AM - 9:30 PM (All Days Open)',
  address: 'Near Bus Stand, Thiruvallur & Manali',
  socials: [
    {
      id: 'insta-thiruvallur',
      platform: 'instagram',
      label: 'Thiruvallur',
      ariaLabel: 'NP Grand Thiruvallur Instagram',
      url: 'https://www.instagram.com/n_p_grand_thiruvallur/'
    },
    {
      id: 'insta-manali',
      platform: 'instagram',
      label: 'Manali',
      ariaLabel: 'NP Grand Manali Branch Instagram',
      url: 'https://www.instagram.com/n_p_grandmanali/'
    },
    {
      id: 'whatsapp',
      platform: 'whatsapp',
      label: 'WhatsApp',
      ariaLabel: 'Chat on WhatsApp (+91 94801 73737)',
      url: 'https://wa.me/919480173737'
    }
  ],
  branches: [
    {
      name: 'Thiruvallur Showroom',
      address: 'Near Bus Stand, Thiruvallur, Tamil Nadu, India',
      instagramLabel: '@n_p_grand_thiruvallur',
      instagramUrl: 'https://www.instagram.com/n_p_grand_thiruvallur/'
    },
    {
      name: 'Manali Showroom',
      address: 'Near Bus Stand, Manali, Chennai, Tamil Nadu, India',
      instagramLabel: '@n_p_grandmanali',
      instagramUrl: 'https://www.instagram.com/n_p_grandmanali/'
    }
  ]
};

const LEGACY_PLACEHOLDER_ADDRESSES = new Set([
  'ambattur, chennai - 600053, tamil nadu, india',
  'plot 42, creative district, indiranagar, bengaluru, ka, india',
  'plot 42, design district, bengaluru, india'
]);

const LEGACY_PLACEHOLDER_PHONES = new Set([
  '+91 98765 43210',
  '9876543210'
]);

const LEGACY_PLACEHOLDER_HOURS = new Set([
  'mon - sat, 9:00 am - 6:00 pm',
  'mon–fri, 10am – 6pm ist'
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

export function resolveStorePhone(rawPhone) {
  const trimmed = String(rawPhone || '').trim();
  if (!trimmed || LEGACY_PLACEHOLDER_PHONES.has(trimmed.toLowerCase())) {
    return STORE_INFO.phone;
  }
  return trimmed;
}

export function resolveStoreHours(rawHours) {
  const trimmed = String(rawHours || '').trim();
  if (!trimmed || LEGACY_PLACEHOLDER_HOURS.has(trimmed.toLowerCase())) {
    return STORE_INFO.hours;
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
