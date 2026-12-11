import React from 'react';
import Link from 'next/link';
import { PolicyPageLayout } from '../../components/layout/PolicyPageLayout';
import { buildSeoMetadata, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Privacy Policy',
  description: 'Learn how NP Grand Shopping collects, protects, and uses your personal details, order history, and payment information safely.',
  path: '/privacy-policy',
  keywords: ['NP Grand privacy policy', 'data protection', 'payment security India']
});

export default function PrivacyPolicyPage() {
  return (
    <PolicyPageLayout
      eyebrow="Your Data & Trust"
      title="Privacy Policy"
      subtitle="We respect your privacy and collect only what is needed to fulfill your orders smoothly and keep your account secure."
      updatedLabel="Last Updated: 2026"
      currentPath="/privacy-policy"
    >
      <section className="policy-card">
        <h2>1. Information We Collect</h2>
        <ul>
          <li><strong>Account & Delivery Details:</strong> Your name, mobile number, email address, and shipping/billing address provided during registration, checkout, or store billing.</li>
          <li><strong>Order & Support Records:</strong> Items purchased, order numbers, return inquiries, and messages sent via our contact form.</li>
          <li><strong>Essential Browser Storage:</strong> Local session state for your shopping cart, wishlist, and signed-in session.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>2. How We Use Your Information</h2>
        <ul>
          <li>To process, pack, ship, and track your orders from our stores to your delivery address.</li>
          <li>To share critical order notifications, invoice receipts, and delivery updates.</li>
          <li>To assist you promptly with returns, exchanges, or customer support inquiries.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>3. Payment Security</h2>
        <p>
          Online payments are processed securely through <strong>Razorpay</strong> using industry-standard TLS encryption. NP Grand Shopping never stores your full debit/credit card numbers, CVV, or UPI PIN on its servers.
        </p>
      </section>

      <section className="policy-card">
        <h2>4. Data Sharing & Retention</h2>
        <p>
          We do not sell or rent your personal contact information. Details such as your name, address, and phone number are shared strictly with authorized courier/logistics partners and payment processors solely to complete your order.
        </p>
      </section>

      <section className="policy-card">
        <h2>5. Your Rights & Contact</h2>
        <p>
          You may review or request correction/deletion of your account details anytime by contacting our support team at <strong>{STORE_INFO.email}</strong>, calling <strong>{STORE_INFO.phone}</strong>, or writing to us via <Link href="/contact" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>Contact Us</Link> ({STORE_INFO.address}).
        </p>
      </section>
    </PolicyPageLayout>
  );
}
