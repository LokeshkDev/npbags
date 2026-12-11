import React from 'react';
import Link from 'next/link';
import '../../styles/policy.css';
import { ContactFormClient } from '../../components/contact/ContactFormClient';
import { getCMSSections } from '../../lib/api';
import { buildSeoMetadata, resolveStoreAddress, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Contact Us — Thiruvallur & Manali Showrooms',
  description: 'Contact NP Grand Shopping concierge by phone, email, or visit our retail stores near Bus Stand in Thiruvallur & Manali for bags, jewellery, footwear, and gifts.',
  path: '/contact',
  keywords: ['contact NP Grand', 'NP Grand Thiruvallur', 'NP Grand Manali', 'customer support']
});

export default async function ContactPage() {
  const sections = await getCMSSections();
  const footerData = sections?.footer_section || {};
  const contactPhone = footerData.phone || STORE_INFO.phone;
  const contactEmail = footerData.email || STORE_INFO.email;
  const workingHours = footerData.hours || STORE_INFO.hours;
  const shopAddress = resolveStoreAddress(footerData.address);

  const contactJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: STORE_INFO.brandName,
    telephone: contactPhone,
    email: contactEmail,
    openingHours: workingHours,
    address: {
      '@type': 'PostalAddress',
      streetAddress: shopAddress,
      addressRegion: 'Tamil Nadu',
      addressCountry: 'IN'
    }
  };

  return (
    <div className="contact-page" style={{ padding: '48px 0 96px' }}>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(contactJsonLd) }}
      />

      <div className="container" style={{ maxWidth: '1020px' }}>
        <nav className="breadcrumbs" aria-label="Breadcrumb" style={{ marginBottom: '28px' }}>
          <Link href="/">Home</Link>
          <span className="breadcrumbs-sep" aria-hidden="true">/</span>
          <span className="breadcrumbs-current">Contact Us</span>
        </nav>

        <div className="eyebrow">Here for you</div>
        <h1 style={{ fontSize: 'clamp(30px, 4vw, 44px)', marginBottom: '14px' }}>Get in touch</h1>
        <p style={{ color: 'var(--muted)', fontSize: '16px', marginBottom: '40px', maxWidth: '640px', lineHeight: 1.7 }}>
          Have a question regarding an order, delivery status, or product availability? Message our concierge team or visit our Thiruvallur &amp; Manali showrooms.
        </p>

        <div className="contact-grid">
          <ContactFormClient />

          <aside className="contact-info-card" aria-label="Direct Contact and Store Locations">
            <h2 style={{ fontSize: '22px' }}>Direct Inquiries &amp; Store Address</h2>

            <div style={{ display: 'grid', gap: '16px', fontSize: '14.5px', lineHeight: 1.65 }}>
              <div>
                <strong>Customer Support Email:</strong>
                <div>
                  <a href={`mailto:${contactEmail}`} style={{ color: 'var(--brand-green)', fontWeight: 600 }}>
                    {contactEmail}
                  </a>
                </div>
              </div>

              <div>
                <strong>Phone Concierge:</strong>
                <div>
                  <a href={`tel:${contactPhone.replace(/[^+\d]/g, '')}`} style={{ fontWeight: 600 }}>
                    {contactPhone}
                  </a>{' '}
                  <span style={{ color: 'var(--muted)' }}>({workingHours})</span>
                </div>
              </div>

              <div>
                <strong>Shop Address:</strong>
                <div style={{ fontWeight: 600, color: 'var(--ink)' }}>{shopAddress}</div>
              </div>

              <div style={{ display: 'grid', gap: '10px', marginTop: '4px' }}>
                {STORE_INFO.branches.map((branch) => (
                  <div key={branch.name} className="contact-branch-card">
                    <div style={{ fontWeight: 700, fontSize: '13.5px', color: 'var(--brand-green-dark)' }}>
                      {branch.name}
                    </div>
                    <div style={{ fontSize: '13.5px', color: '#374151' }}>{branch.address}</div>
                  </div>
                ))}
              </div>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '14px', marginTop: '4px' }}>
                <strong>Quick Customer Care Links:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', marginTop: '8px' }}>
                  <Link href="/shipping-delivery" className="text-link">Shipping &amp; Delivery</Link>
                  <span aria-hidden="true">·</span>
                  <Link href="/returns-refunds" className="text-link">Returns &amp; Refunds</Link>
                  <span aria-hidden="true">·</span>
                  <Link href="/faqs" className="text-link">FAQs</Link>
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
