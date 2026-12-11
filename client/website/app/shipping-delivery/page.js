import React from 'react';
import Link from 'next/link';
import { PolicyPageLayout } from '../../components/layout/PolicyPageLayout';
import { getDeliverySettings } from '../../lib/api';
import { buildSeoMetadata, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Shipping & Delivery Policy',
  description: 'Fast dispatch and doorstep delivery across Thiruvallur, Manali, Chennai, and all over India from NP Grand Shopping. Check free shipping threshold, timelines, and order tracking.',
  path: '/shipping-delivery',
  keywords: ['NP Grand shipping', 'delivery policy', 'free shipping', 'Thiruvallur Manali store delivery']
});

export default async function ShippingDeliveryPage() {
  const delivery = await getDeliverySettings({ revalidateSeconds: 60, tags: ['cms'] });
  const freeAbove = Number(delivery?.free_delivery_threshold ?? 499);
  const standardFee = Number(delivery?.standard_shipping_fee ?? 49);
  const eta = delivery?.estimated_delivery_days || '2-4 business days';
  const codActive = delivery?.cod_enabled === true || delivery?.cod_enabled === 1 || delivery?.cod_enabled === '1';

  return (
    <PolicyPageLayout
      eyebrow="Shipping & Dispatch"
      title="Shipping & Delivery"
      subtitle="Transparent delivery timelines, complimentary shipping thresholds, and reliable courier tracking from our Thiruvallur & Manali stores to your doorstep."
      updatedLabel="Pan-India Delivery · Fast Local Dispatch"
      currentPath="/shipping-delivery"
    >
      <div className="policy-highlights">
        <div className="policy-stat">
          <div className="policy-stat-label">Free Shipping</div>
          <div className="policy-stat-val">Orders ₹{freeAbove}+</div>
        </div>
        <div className="policy-stat">
          <div className="policy-stat-label">Standard Shipping</div>
          <div className="policy-stat-val">₹{standardFee} Flat Rate</div>
        </div>
        <div className="policy-stat">
          <div className="policy-stat-label">Estimated Delivery</div>
          <div className="policy-stat-val">{eta}</div>
        </div>
        <div className="policy-stat">
          <div className="policy-stat-label">Cash on Delivery</div>
          <div className="policy-stat-val">{codActive ? 'Available' : 'Prepaid Only'}</div>
        </div>
      </div>

      <section className="policy-card">
        <h2>Order Processing & Dispatch</h2>
        <p>
          All confirmed orders placed on NP Grand Shopping are carefully packed at our fulfilment hub ({STORE_INFO.address}) and dispatched within <strong>24 business hours</strong> (excluding Sundays and public holidays).
        </p>
        <ul>
          <li>Orders placed before 2:00 PM IST on working days are typically handed over to our courier partner the same day.</li>
          <li>Every parcel undergoes a multi-point quality check on zippers, straps, clasps, and protective packaging before dispatch.</li>
          <li>Once shipped, you receive live tracking details via SMS/WhatsApp and inside your <Link href="/account" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>My Account</Link> order history.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>Delivery Coverage & Estimated Timelines</h2>
        <ul>
          <li><strong>Thiruvallur, Manali & Chennai Region:</strong> 1–2 business days from dispatch.</li>
          <li><strong>Rest of Tamil Nadu & South India:</strong> {eta} via trusted express surface/air partners.</li>
          <li><strong>Rest of India:</strong> 3–6 business days depending on PIN code serviceability.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>Shipping Charges & Payment Modes</h2>
        <p>
          Enjoy <strong>free standard shipping</strong> on all qualifying carts of <strong>₹{freeAbove} or above</strong>. For orders below ₹{freeAbove}, a flat standard shipping fee of <strong>₹{standardFee}</strong> applies automatically at checkout.
        </p>
        <p>
          {codActive
            ? 'We support secure online payments (UPI, Cards, NetBanking via Razorpay) as well as Cash on Delivery (COD) for eligible PIN codes.'
            : 'All orders are currently processed via instant online payments (UPI, Debit/Credit Cards, NetBanking) for faster contactless delivery.'}
        </p>
      </section>

      <section className="policy-card">
        <h2>Damaged or Delayed Packages</h2>
        <p>
          If the outer tamper-evident seal appears damaged upon arrival, please record a quick unboxing photo/video and contact us within 48 hours via our <Link href="/contact" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>Contact Us</Link> page or at <strong>{STORE_INFO.phone}</strong>.
        </p>
      </section>
    </PolicyPageLayout>
  );
}
