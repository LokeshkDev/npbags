import React from 'react';
import Link from 'next/link';
import '../../styles/policy.css';
import { ContactFormClient } from '../../components/contact/ContactFormClient';
import { getCMSSections } from '../../lib/api';
import {
  buildSeoMetadata,
  resolveStoreAddress,
  resolveStoreHours,
  resolveStorePhone,
  STORE_INFO
} from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Contact Us — Thiruvallur & Manali Showrooms',
  description: 'Contact NP Grand Shopping concierge on phone/WhatsApp +91 94801 73737, email, or visit our retail stores near Bus Stand in Thiruvallur & Manali (open 9:30 AM - 9:30 PM all days).',
  path: '/contact',
  keywords: ['contact NP Grand', 'NP Grand Thiruvallur', 'NP Grand Manali', '9480173737']
});

export default async function ContactPage() {
  const sections = await getCMSSections();
  const footerData = sections?.footer_section || {};
  const contactPhone = resolveStorePhone(footerData.phone);
  const contactEmail = footerData.email || STORE_INFO.email;
  const workingHours = resolveStoreHours(footerData.hours);
  const shopAddress = resolveStoreAddress(footerData.address);

  const contactJsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Store',
    name: STORE_INFO.brandName,
    telephone: contactPhone,
    email: contactEmail,
    openingHours: 'Mo-Su 09:30-21:30',
    sameAs: STORE_INFO.socials.map((s) => s.url),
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
        dangerouslySetInnerHTML={{ __html: JSON.stringify(contactJsonLd).replace(/</g, '\\u003c') }}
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
          Have a question regarding an order, delivery status, or product availability? Message our concierge team on WhatsApp or visit our Thiruvallur &amp; Manali showrooms.
        </p>

        <div className="contact-grid">
          <ContactFormClient />

          <aside className="contact-info-card" aria-label="Direct Contact and Store Locations">
            <h2 style={{ fontSize: '22px' }}>Direct Inquiries &amp; Store Address</h2>

            <div style={{ display: 'grid', gap: '16px', fontSize: '14.5px', lineHeight: 1.65 }}>
              <div>
                <strong>Mobile &amp; WhatsApp:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', alignItems: 'center', marginTop: '4px' }}>
                  <a href={`tel:${contactPhone.replace(/[^+\d]/g, '')}`} style={{ fontWeight: 700, color: 'var(--ink)' }}>
                    {contactPhone}
                  </a>
                  <a
                    href={STORE_INFO.whatsappUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: '5px',
                      padding: '4px 10px',
                      borderRadius: '999px',
                      background: 'var(--np-green-light)',
                      color: 'var(--brand-green-dark)',
                      fontSize: '12.5px',
                      fontWeight: 700
                    }}
                  >
                    Chat on WhatsApp →
                  </a>
                </div>
              </div>

              <div>
                <strong>Shop Timings:</strong>
                <div>{workingHours}</div>
              </div>

              <div>
                <strong>Customer Support Email:</strong>
                <div>
                  <a href={`mailto:${contactEmail}`} style={{ color: 'var(--brand-green)', fontWeight: 600 }}>
                    {contactEmail}
                  </a>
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
                    <div style={{ fontSize: '13.5px', color: '#374151', marginBottom: '6px' }}>{branch.address}</div>
                    <a
                      href={branch.instagramUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link"
                      style={{ fontSize: '12.5px', color: 'var(--brand-green)' }}
                    >
                      Instagram: {branch.instagramLabel} →
                    </a>
                  </div>
                ))}
              </div>

              <div style={{ borderTop: '1px solid var(--line)', paddingTop: '14px', marginTop: '4px' }}>
                <strong>Follow &amp; Connect:</strong>
                <div style={{ display: 'flex', flexWrap: 'wrap', gap: '10px', marginTop: '8px' }}>
                  {STORE_INFO.socials.map((item) => (
                    <a
                      key={item.id}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-link"
                      style={{ color: 'var(--brand-green)' }}
                    >
                      {item.platform === 'instagram' ? `Instagram (${item.label})` : item.label} →
                    </a>
                  ))}
                </div>
              </div>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
