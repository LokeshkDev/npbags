import React from 'react';
import Link from 'next/link';
import '../../styles/policy.css';
import { CUSTOMER_CARE_LINKS, STORE_INFO } from '../../lib/store-info';

export function PolicyPageLayout({
  eyebrow = 'Customer Care',
  title,
  subtitle,
  updatedLabel,
  currentPath,
  children,
  jsonLd = null
}) {
  return (
    <div className="policy-page">
      {jsonLd && (
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }}
        />
      )}

      <div className="container">
        <nav className="breadcrumbs" aria-label="Breadcrumb" style={{ marginBottom: '28px' }}>
          <Link href="/">Home</Link>
          <span className="breadcrumbs-sep" aria-hidden="true">/</span>
          <span className="breadcrumbs-current">{title}</span>
        </nav>

        <header className="policy-hero">
          <div className="eyebrow">{eyebrow}</div>
          <h1>{title}</h1>
          {subtitle && <p className="policy-subtitle">{subtitle}</p>}
          {updatedLabel && <div className="policy-meta-badge">{updatedLabel}</div>}
        </header>

        <div className="policy-grid">
          <main className="policy-content">{children}</main>

          <aside className="policy-sidebar" aria-label="Customer Care Navigation">
            <div className="policy-nav-box">
              <div className="policy-nav-title">Customer Care</div>
              <ul className="policy-nav-list">
                {CUSTOMER_CARE_LINKS.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={`policy-nav-link ${currentPath === item.href ? 'is-active' : ''}`}
                      aria-current={currentPath === item.href ? 'page' : undefined}
                    >
                      <span>{item.label}</span>
                      <span aria-hidden="true">→</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>

            <div className="policy-help-box">
              <h3>Visit Our Showrooms</h3>
              <p>
                <strong>Address:</strong> {STORE_INFO.address}
              </p>
              <p>
                <strong>Phone:</strong> {STORE_INFO.phone}
                <br />
                <strong>Hours:</strong> {STORE_INFO.hours}
              </p>
              <Link
                href="/contact"
                className="btn"
                style={{ width: '100%', minHeight: '42px', padding: '10px 16px', marginTop: '4px' }}
              >
                Contact Concierge →
              </Link>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
