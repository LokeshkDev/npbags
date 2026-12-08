import { Anybody, DM_Sans } from 'next/font/google';
import '../styles/tokens.css';
import '../styles/admin.css';
import { AdminProviders } from '../components/AdminProviders';

const anybody = Anybody({
  subsets: ['latin'],
  weight: ['600', '700', '800'],
  variable: '--font-anybody',
  display: 'swap'
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
  variable: '--font-dm-sans',
  display: 'swap'
});

export const metadata = {
  title: 'NP Grand — Admin Control Dashboard',
  description: 'Enterprise administration dashboard for NP Grand e-commerce platform',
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

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${anybody.variable} ${dmSans.variable}`}>
      <head>
        <link rel="preconnect" href={R2_ORIGIN} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href={R2_ORIGIN} />
        {API_ORIGIN && (
          <>
            <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />
            <link rel="dns-prefetch" href={API_ORIGIN} />
          </>
        )}
      </head>
      <body style={{ fontFamily: 'var(--font-body, "DM Sans", sans-serif)' }}>
        <AdminProviders>
          {children}
        </AdminProviders>
      </body>
    </html>
  );
}

