import dynamic from 'next/dynamic';
import { Fraunces, Outfit, Plus_Jakarta_Sans, Playfair_Display, Inter } from 'next/font/google';
import '../styles/tokens.css';
import '../styles/global.css';
import '../styles/components.css';
import '../styles/screenshot-theme.css';

import { CartProvider } from '../lib/cart-context';
import { WishlistProvider } from '../lib/wishlist-context';
import { QuickViewProvider } from '../lib/quickview-context';
import { AuthProvider } from '../lib/auth-context';

import { SiteAnnouncement } from '../components/layout/SiteAnnouncement';
import { SiteHeader } from '../components/layout/SiteHeader';
import { SiteFooter } from '../components/layout/SiteFooter';
import { Toast } from '../components/layout/Toast';
import { getCMSSections } from '../lib/api';

const CartDrawer = dynamic(
  () => import('../components/layout/CartDrawer').then((m) => m.CartDrawer),
  { ssr: false }
);
const QuickViewModal = dynamic(
  () => import('../components/layout/QuickViewModal').then((m) => m.QuickViewModal),
  { ssr: false }
);
const GrandLaunchOverlay = dynamic(
  () => import('../components/layout/GrandLaunchOverlay').then((m) => m.GrandLaunchOverlay),
  { ssr: false }
);

const fraunces = Fraunces({
  subsets: ['latin'],
  weight: ['500', '600', '700', '800'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-fraunces'
});

const outfit = Outfit({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-outfit'
});

const plusJakartaSans = Plus_Jakarta_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-jakarta'
});

const playfairDisplay = Playfair_Display({
  subsets: ['latin'],
  weight: ['400', '600', '700'],
  style: ['normal', 'italic'],
  display: 'swap',
  variable: '--font-playfair'
});

const inter = Inter({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  display: 'swap',
  variable: '--font-inter'
});

const fontClasses = `${fraunces.variable} ${outfit.variable} ${plusJakartaSans.variable} ${playfairDisplay.variable} ${inter.variable}`;

export const metadata = {
  title: 'NP Grand Shopping — Everyday, Elevated | Premium Bags, Jewellery & Essentials',
  description: 'Shop curated handbags, jewellery, footwear, water bottles, and lifestyle essentials for women, men, and kids with premium craftsmanship and complimentary delivery over ₹499.',
  icons: {
    icon: '/assets/brand-logo.png',
    apple: '/assets/brand-logo.png'
  }
};

const R2_ORIGIN = 'https://pub-0ab0409617d644dc89e6a794ae514f56.r2.dev';
let API_ORIGIN = '';
try {
  const parsed = new URL(process.env.NEXT_PUBLIC_API_URL || '');
  if (parsed.hostname && parsed.hostname !== 'localhost' && parsed.hostname !== '127.0.0.1') {
    API_ORIGIN = parsed.origin;
  }
} catch (_) {}

export default async function RootLayout({ children }) {
  const sections = await getCMSSections();

  return (
    <html lang="en" className={fontClasses} suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{
            __html: "(function(){try{var p=new URLSearchParams(location.search);if(p.get('launch')==='1'||p.get('relaunch')==='1'||localStorage.getItem('npgrand_launch_cached_active_v1')==='1'){document.documentElement.classList.add('np-launch-pending');setTimeout(function(){document.documentElement.classList.remove('np-launch-pending');},2500);}}catch(e){}})();"
          }}
        />
        <link rel="preconnect" href={R2_ORIGIN} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href={R2_ORIGIN} />
        {API_ORIGIN && (
          <>
            <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={API_ORIGIN} />
          </>
        )}
      </head>
      <body suppressHydrationWarning>
        <AuthProvider>
          <CartProvider>
            <WishlistProvider>
              <QuickViewProvider>
                <SiteAnnouncement data={sections?.announcement} />
                <SiteHeader navigationData={sections?.main_navigation} />
                <main id="main-content">{children}</main>
                <SiteFooter data={sections?.footer_section} />
                <CartDrawer />
                <QuickViewModal />
                <GrandLaunchOverlay />
                <Toast />
              </QuickViewProvider>
            </WishlistProvider>
          </CartProvider>
        </AuthProvider>
      </body>
    </html>
  );
}
