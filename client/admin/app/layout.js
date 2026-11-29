import { Anybody, DM_Sans } from 'next/font/google';
import '../styles/tokens.css';
import '../styles/admin.css';
import { AdminProviders } from '../components/AdminProviders';

const anybody = Anybody({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800', '900'],
  variable: '--font-anybody',
  display: 'swap'
});

const dmSans = DM_Sans({
  subsets: ['latin'],
  weight: ['400', '500', '600', '700', '800'],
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

export default function RootLayout({ children }) {
  return (
    <html lang="en" className={`${anybody.variable} ${dmSans.variable}`}>
      <body style={{ fontFamily: 'var(--font-body, "DM Sans", sans-serif)' }}>
        <AdminProviders>
          {children}
        </AdminProviders>
      </body>
    </html>
  );
}

