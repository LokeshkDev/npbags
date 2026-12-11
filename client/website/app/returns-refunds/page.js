import React from 'react';
import Link from 'next/link';
import { PolicyPageLayout } from '../../components/layout/PolicyPageLayout';
import { getDeliverySettings } from '../../lib/api';
import { buildSeoMetadata, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Returns, Exchanges & Refunds Policy',
  description: 'Read NP Grand Shopping return eligibility, exchange timelines, store drop-offs at Thiruvallur & Manali, and refund processing rules.',
  path: '/returns-refunds',
  keywords: ['NP Grand returns', 'refund policy', 'product exchange', 'Thiruvallur Manali returns']
});

export default async function ReturnsRefundsPage() {
  const delivery = await getDeliverySettings({ revalidateSeconds: 60, tags: ['cms'] });
  const returnDays = Number(delivery?.return_window_days ?? 30);

  return (
    <PolicyPageLayout
      eyebrow="Returns & Care"
      title="Returns & Refunds"
      subtitle="Shop with confidence—easy exchanges, transparent eligibility, and prompt refunds across our online and in-store collections."
      updatedLabel={`${returnDays}-Day Return Window`}
      currentPath="/returns-refunds"
    >
      <div className="policy-highlights">
        <div className="policy-stat">
          <div className="policy-stat-label">Return Window</div>
          <div className="policy-stat-val">Within {returnDays} Days</div>
        </div>
        <div className="policy-stat">
          <div className="policy-stat-label">Refund Processing</div>
          <div className="policy-stat-val">5–7 Business Days</div>
        </div>
        <div className="policy-stat">
          <div className="policy-stat-label">In-Store Exchange</div>
          <div className="policy-stat-val">Thiruvallur &amp; Manali</div>
        </div>
      </div>

      <section className="policy-card">
        <h2>Return & Exchange Eligibility</h2>
        <p>
          We accept returns and exchanges within <strong>{returnDays} days</strong> from the date of delivery when the product meets the conditions below:
        </p>
        <ul>
          <li>The item is unused, unwashed, and in its original condition with all brand price tags, barcode stickers, dust bags, and boxes intact.</li>
          <li>Footwear must show no outdoor sole wear and be returned inside its original shoe box.</li>
          <li>Defective, wrong-item, or transit-damaged orders qualify for a complimentary reverse pickup or priority replacement.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>Non-Returnable & Hygiene Items</h2>
        <ul>
          <li>Pierced earrings and intimate fashion jewellery cannot be returned once the hygiene seal is opened, unless received damaged or incorrect.</li>
          <li>Final-clearance promotional giveaways or customized/monogrammed items.</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>How to Initiate a Return or Store Exchange</h2>
        <ul>
          <li><strong>Online Request:</strong> Share your Order Number (visible in <Link href="/account" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>My Account</Link>) via our <Link href="/contact" style={{ color: 'var(--brand-green)', fontWeight: 700 }}>Contact Us</Link> page or call <strong>{STORE_INFO.phone}</strong>.</li>
          <li><strong>Showroom Drop-Off:</strong> You may also exchange eligible items with your bill/order receipt directly at our showrooms ({STORE_INFO.address}).</li>
        </ul>
      </section>

      <section className="policy-card">
        <h2>Refund Timelines</h2>
        <ul>
          <li><strong>Prepaid Orders (UPI / Card / NetBanking):</strong> Credited back to the original payment source within <strong>5–7 business days</strong> after quality inspection.</li>
          <li><strong>Cash on Delivery Orders:</strong> Transferred via NEFT or UPI to your nominated bank account within 5–7 business days of verification.</li>
          <li>Note: Original shipping charges (if paid on orders below the free-shipping limit) are non-refundable unless the return is due to our error or a defective item.</li>
        </ul>
      </section>
    </PolicyPageLayout>
  );
}
