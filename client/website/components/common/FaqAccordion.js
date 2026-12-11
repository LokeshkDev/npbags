'use client';

import React, { useMemo, useState } from 'react';

export function FaqAccordion({ groups = [] }) {
  const [query, setQuery] = useState('');
  const [openId, setOpenId] = useState(groups[0]?.items?.[0]?.id || null);

  const filteredGroups = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        ...g,
        items: g.items.filter(
          (item) =>
            item.q.toLowerCase().includes(q) ||
            item.a.toLowerCase().includes(q)
        )
      }))
      .filter((g) => g.items.length > 0);
  }, [groups, query]);

  return (
    <div style={{ display: 'grid', gap: '24px' }}>
      <div className="faq-toolbar">
        <label htmlFor="faq-search-input" className="sr-only">
          Search FAQs
        </label>
        <input
          id="faq-search-input"
          type="search"
          className="faq-search"
          placeholder="Search questions (shipping, COD, returns, Thiruvallur store...)"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </div>

      {filteredGroups.length === 0 ? (
        <div className="policy-card">
          <p>No matching questions found. Try another keyword or reach out via our Contact Us page.</p>
        </div>
      ) : (
        filteredGroups.map((group) => (
          <section key={group.category} aria-label={group.category}>
            <h2 className="faq-group-title">{group.category}</h2>
            <div className="faq-list">
              {group.items.map((item) => {
                const isOpen = openId === item.id;
                return (
                  <div key={item.id} className="faq-item">
                    <button
                      type="button"
                      className="faq-trigger"
                      aria-expanded={isOpen}
                      aria-controls={`faq-panel-${item.id}`}
                      onClick={() => setOpenId(isOpen ? null : item.id)}
                    >
                      <span>{item.q}</span>
                      <span aria-hidden="true" style={{ fontSize: '18px', fontWeight: 700, flexShrink: 0 }}>
                        {isOpen ? '−' : '+'}
                      </span>
                    </button>
                    {isOpen && (
                      <div id={`faq-panel-${item.id}`} className="faq-answer">
                        {item.a}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </section>
        ))
      )}
    </div>
  );
}
