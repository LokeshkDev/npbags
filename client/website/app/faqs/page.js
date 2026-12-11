import React from 'react';
import { PolicyPageLayout } from '../../components/layout/PolicyPageLayout';
import { FaqAccordion } from '../../components/common/FaqAccordion';
import { getDeliverySettings } from '../../lib/api';
import { buildSeoMetadata, STORE_INFO } from '../../lib/store-info';

export const metadata = buildSeoMetadata({
  title: 'Frequently Asked Questions (FAQs)',
  description: 'Answers to common questions about NP Grand Shopping orders, delivery timelines, Cash on Delivery, returns, jewellery care, and our Thiruvallur & Manali stores.',
  path: '/faqs',
  keywords: ['NP Grand FAQs', 'order tracking help', 'Thiruvallur Manali showroom hours', 'shipping questions']
});

export default async function FaqsPage() {
  const delivery = await getDeliverySettings({ revalidateSeconds: 60, tags: ['cms'] });
  const freeAbove = Number(delivery?.free_delivery_threshold ?? 499);
  const standardFee = Number(delivery?.standard_shipping_fee ?? 49);
  const eta = delivery?.estimated_delivery_days || '2-4 business days';
  const returnDays = Number(delivery?.return_window_days ?? 30);
  const codActive = delivery?.cod_enabled === true || delivery?.cod_enabled === 1 || delivery?.cod_enabled === '1';

  const groups = [
    {
      category: 'Orders & Delivery',
      items: [
        {
          id: 'ship-1',
          q: 'How much does delivery cost and when is shipping free?',
          a: `Orders of ₹${freeAbove} or more qualify for free standard shipping across India. Orders below ₹${freeAbove} carry a flat ₹${standardFee} delivery fee.`
        },
        {
          id: 'ship-2',
          q: 'How long will my order take to arrive?',
          a: `Most orders are dispatched within 24 working hours and delivered within ${eta} across Tamil Nadu and South India (1–2 days locally in Thiruvallur, Manali, and Chennai).`
        },
        {
          id: 'ship-3',
          q: 'How can I track my order status?',
          a: 'Log in to the My Account page using your registered phone number or email to view real-time order confirmation, packing, and dispatch updates.'
        }
      ]
    },
    {
      category: 'Payments & Offers',
      items: [
        {
          id: 'pay-1',
          q: 'What payment methods do you accept?',
          a: codActive
            ? 'We accept UPI, Visa, Mastercard, RuPay, NetBanking, Wallets via Razorpay, as well as Cash on Delivery (COD) for eligible orders.'
            : 'We accept UPI, Visa, Mastercard, RuPay, NetBanking, and Digital Wallets powered by Razorpay.'
        },
        {
          id: 'pay-2',
          q: 'How do promo codes work at checkout?',
          a: 'Enter an active coupon code inside your Cart Drawer or on the Checkout page before paying. Qualifying discounts apply instantly to your order summary.'
        }
      ]
    },
    {
      category: 'Returns, Jewellery & Store Visits',
      items: [
        {
          id: 'ret-1',
          q: 'What is your return and exchange policy?',
          a: `Unused items with original tags and packaging can be returned or exchanged within ${returnDays} days of delivery. You can also exchange eligible items at our Thiruvallur or Manali stores.`
        },
        {
          id: 'ret-2',
          q: 'Where are NP Grand physical shops located?',
          a: `You can visit our showrooms at ${STORE_INFO.address}, open ${STORE_INFO.hours}. Call ${STORE_INFO.phone} for stock checks.`
        },
        {
          id: 'ret-3',
          q: 'How should I care for fashion jewellery and handbags?',
          a: 'Keep jewellery away from direct perfume, water, and sprays, and store pieces inside dry zip pouches. Wipe handbags softly with a damp cloth and store upright.'
        }
      ]
    }
  ];

  const faqSchema = {
    '@context': 'https://schema.org',
    '@type': 'FAQPage',
    mainEntity: groups.flatMap((g) =>
      g.items.map((item) => ({
        '@type': 'Question',
        name: item.q,
        acceptedAnswer: {
          '@type': 'Answer',
          text: item.a
        }
      }))
    )
  };

  return (
    <PolicyPageLayout
      eyebrow="Help Center"
      title="FAQs"
      subtitle="Quick answers on shipping, payments, returns, product care, and our Thiruvallur & Manali retail stores."
      updatedLabel="Updated Help Guide"
      currentPath="/faqs"
      jsonLd={faqSchema}
    >
      <FaqAccordion groups={groups} />
    </PolicyPageLayout>
  );
}
