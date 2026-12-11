import React from 'react';
import Link from 'next/link';
import { PolicyPageLayout } from '../../components/layout/PolicyPageLayout';
import { buildSeoMetadata, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Terms & Conditions',
  description: 'Review the Terms & Conditions governing purchases, pricing, product usage, cancellations, and intellectual property on NP Grand Shopping.',
  path: '/terms-and-conditions',
  keywords: ['NP Grand terms', 'terms and conditions', 'ecommerce policy India']
});

export default function TermsAndConditionsPage() {
  return (
    <PolicyPageLayout
      eyebrow="Legal & Policies"
      title="Terms & Conditions"
      subtitle={`Please read these terms carefully before browsing or placing an order with ${STORE_INFO.brandName}.`}
      updatedLabel="Effective: 2026"
      currentPath="/terms-and-conditions"
    >
      <section className="policy-card">
        <h2>1. General & Acceptance of Terms</h2>
        <p>
          By accessing NP Grand Shopping or placing an order online or at our stores ({STORE_INFO.address}), you agree to comply with these Terms &amp; Conditions and our Privacy, Shipping, and Returns policies.
        </p>
      </section>

      <section className="policy-card">
        <h2>2. Product Listings, Pricing & Taxes</h2>
        <ul>
          <li>All product prices are displayed in Indian Rupees (₹) inclusive of applicable GST unless explicitly stated otherwise.</li>
          <li>While we strive for photographic accuracy, slight colour or texture variations may occur due to lighting, screen calibration, or handcrafted finishes.</li>
          <li>We reserve the right to update product pricing, stock availability, and promotional offers without prior notice.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>3. Order Acceptance & Cancellation</h2>
        <p>
          Receipt of an automated order confirmation does not constitute final acceptance if an item becomes unexpectedly out of stock or exhibits a clear pricing error. If we must cancel an order after payment, 100% of the paid amount is refunded promptly.
        </p>
        <p>
          You may request cancellation prior to dispatch by reaching out on our <Link href="/contact" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>Contact Us</Link> page or calling <strong>{STORE_INFO.phone}</strong>.
        </p>
      </section>

      <section className="policy-card">
        <h2>4. Intellectual Property</h2>
        <p>
          All NP Grand Shopping brand marks, logos, product photography, descriptions, and website layouts are the property of NP Grand Shopping and may not be reproduced commercially without written permission.
        </p>
      </section>

      <section className="policy-card">
        <h2>5. Governing Law & Disputes</h2>
        <p>
          These terms are governed by the laws of India, with subject-matter jurisdiction in Tamil Nadu, India. Questions regarding these terms may be sent to <strong>{STORE_INFO.email}</strong>.
        </p>
      </section>
    </PolicyPageLayout>
  );
}
