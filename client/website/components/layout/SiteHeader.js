'use client';

import React, { useState, useEffect, useMemo, Suspense } from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { useCart } from '../../lib/cart-context';
import { SmartImage } from '../common/SmartImage';

const MobileNavDrawer = dynamic(() => import('./MobileNavDrawer'), { ssr: false });

function CartCountBadge({ count }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  return (
    <span className="cart-count-badge" suppressHydrationWarning>
      {mounted ? (count || 0) : 0}
    </span>
  );
}

const defaultNavItems = [
  {
    label: 'Women',
    url: '/womens',
    sub_items: [
      { label: 'All Women', url: '/womens' },
      { label: 'Handbags', url: '/womens?category=handbags' },
      { label: 'Tote Bags', url: '/womens?category=tote-bags' },
      { label: 'Shoulder Bags', url: '/womens?category=long-shoulder-bags' },
      { label: 'Evening Clutches', url: '/womens?category=clutches-evening-bags' },
      { label: 'Zip Purses', url: '/womens?category=womens-zip-purses' },
      { label: 'Casual Daypacks', url: '/womens?category=womens-casual-daypacks' },
      { label: 'Bag Charms & Scarves', url: '/womens?category=womens-bag-charms' }
    ]
  },
  {
    label: 'Men',
    url: '/mens',
    sub_items: [
      { label: 'All Men', url: '/mens' },
      { label: 'Bifold Wallets', url: '/mens?category=mens-bifold-wallets' },
      { label: 'Slim Cardholders', url: '/mens?category=mens-slim-cardholders' },
      { label: 'Work Backpacks', url: '/mens?category=mens-work-backpacks' },
      { label: 'Leather Belts', url: '/mens?category=mens-leather-belts' }
    ]
  },
  {
    label: 'Boys',
    url: '/boys',
    sub_items: [
      { label: 'All Boys', url: '/boys' }
    ]
  },
  {
    label: 'Girls',
    url: '/girls',
    sub_items: [
      { label: 'All Girls', url: '/girls' }
    ]
  },
  {
    label: 'Kids',
    url: '/kids',
    sub_items: [
      { label: 'All Kids', url: '/kids' },
      { label: 'Coin Pouches', url: '/kids?category=kids-coin-pouches' },
      { label: 'School Backpacks', url: '/kids?category=kids-school-backpacks' },
      { label: 'Cute Keychains', url: '/kids?category=kids-keychains' }
    ]
  },
  {
    label: 'Accessories',
    url: '/shop?category=accessories',
    sub_items: [
      { label: 'All Accessories', url: '/shop?category=accessories' },
      { label: 'Leather Belts', url: '/shop?category=mens-leather-belts' },
      { label: 'Keychains & Charms', url: '/shop?category=keychains' },
      { label: 'Scarves & Charms', url: '/shop?category=womens-bag-charms' }
    ]
  },
  {
    label: 'Bags & Handbags',
    url: '/shop?category=handbags',
    sub_items: [
      { label: 'All Bags', url: '/shop?category=handbags' },
      { label: 'Handbags', url: '/shop?category=handbags' },
      { label: 'Tote Bags', url: '/shop?category=tote-bags' },
      { label: 'Shoulder Bags', url: '/shop?category=long-shoulder-bags' },
      { label: 'Clutches', url: '/shop?category=clutches-evening-bags' },
      { label: 'Backpacks & Travel', url: '/shop?category=backpacks-travel' }
    ]
  },
  {
    label: 'Footwear',
    url: '/shop?category=footwear',
    sub_items: [
      { label: 'All Footwear', url: '/shop?category=footwear' },
      { label: 'Casual Footwear', url: '/shop?category=footwear' },
      { label: 'Sandals & Slides', url: '/shop?category=footwear' }
    ]
  },
  {
    label: 'Water Bottles',
    url: '/shop?category=water-bottles',
    sub_items: [
      { label: 'All Water Bottles', url: '/shop?category=water-bottles' },
      { label: 'Insulated Flasks', url: '/shop?category=water-bottles' },
      { label: 'Stainless Steel', url: '/shop?category=water-bottles' }
    ]
  },
  {
    label: 'Key Chains',
    url: '/shop?category=keychains',
    sub_items: [
      { label: 'All Key Chains', url: '/shop?category=keychains' },
      { label: 'Cute Keychains', url: '/shop?category=kids-keychains' },
      { label: 'Leather Key Rings', url: '/shop?category=keychains' }
    ]
  },
  {
    label: 'Offers',
    url: '/shop?filter=sale',
    sub_items: [
      { label: 'Special Clearance', url: '/shop?filter=sale' },
      { label: 'Under ₹499', url: '/shop?maxPrice=499' },
      { label: 'Under ₹999', url: '/shop?maxPrice=999' }
    ]
  },
  {
    label: 'New Arrivals',
    url: '/shop?filter=new',
    sub_items: [
      { label: 'This Week\'s Drops', url: '/shop?filter=new' },
      { label: 'New in Handbags', url: '/shop?category=handbags&filter=new' },
      { label: 'New in Wallets', url: '/shop?category=wallets-purses&filter=new' }
    ]
  }
];

// Always render header menu labels in Title Case, regardless of how they were typed in admin
function formatMenuLabel(label) {
  if (!label) return '';
  return String(label)
    .toLowerCase()
    .replace(/(^|[\s\-/&])([a-z])/g, (match, separator, character) => separator + character.toUpperCase());
}

function normalizeMenuUrl(rawUrl) {
  const cleaned = String(rawUrl || '').trim();
  if (!cleaned) return '/';
  if (/^https?:\/\//i.test(cleaned) || cleaned.startsWith('/') || cleaned.startsWith('#')) return cleaned;
  return `/${cleaned}`;
}

function normalizeNavItems(items) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => ({
    ...item,
    label: formatMenuLabel(item.label),
    url: normalizeMenuUrl(item.url),
    sub_items: Array.isArray(item.sub_items) ? normalizeNavItems(item.sub_items) : undefined
  }));
}

function collectNavUrls(item, out = []) {
  if (!item) return out;
  if (item.url) out.push(normalizeMenuUrl(item.url));
  if (Array.isArray(item.sub_items)) {
    item.sub_items.forEach((sub) => collectNavUrls(sub, out));
  }
  return out;
}

function parseNavUrlParts(rawUrl) {
  const normalized = normalizeMenuUrl(rawUrl);
  const [pathPart, queryPart = ''] = normalized.split('?');
  return {
    full: queryPart ? `${pathPart}?${queryPart}` : pathPart,
    path: pathPart || '/',
    params: new URLSearchParams(queryPart),
    hasQuery: Boolean(queryPart)
  };
}

function scoreMenuMatch(item, currentPath, currentSearch, currentParams) {
  const urls = collectNavUrls(item);
  const currentFull = currentSearch ? `${currentPath}?${currentSearch}` : currentPath;
  let best = 0;

  for (const raw of urls) {
    const u = parseNavUrlParts(raw);
    if (u.full === currentFull) {
      best = Math.max(best, 4);
      continue;
    }
    if (u.path !== currentPath) {
      if (!u.hasQuery && u.path !== '/' && currentPath.startsWith(`${u.path}/`)) {
        best = Math.max(best, 1);
      }
      continue;
    }
    const itemCat = (u.params.get('category') || '').toLowerCase();
    const curCat = (currentParams.get('category') || '').toLowerCase();
    const itemFilter = (u.params.get('filter') || '').toLowerCase();
    const curFilter = (currentParams.get('filter') || '').toLowerCase();
    const itemMax = u.params.get('maxPrice') || '';
    const curMax = currentParams.get('maxPrice') || '';

    if (itemCat && curCat && itemCat === curCat) {
      best = Math.max(best, 3);
    } else if ((itemFilter && curFilter && itemFilter === curFilter) || (itemMax && curMax && itemMax === curMax)) {
      best = Math.max(best, 2);
    } else if (!u.hasQuery) {
      best = Math.max(best, 1);
    }
  }
  return best;
}

function resolveActiveNavIndex(items, pathname, searchStr, clickedIdx = null) {
  if (!Array.isArray(items) || items.length === 0) return -1;
  const currentPath = pathname || '/';
  const cleanSearch = String(searchStr || '').replace(/^\?/, '');
  const currentParams = new URLSearchParams(cleanSearch);

  if (clickedIdx !== null && clickedIdx >= 0 && clickedIdx < items.length) {
    if (scoreMenuMatch(items[clickedIdx], currentPath, cleanSearch, currentParams) > 0) {
      return clickedIdx;
    }
  }

  let bestIdx = -1;
  let bestScore = 0;
  items.forEach((item, idx) => {
    const score = scoreMenuMatch(item, currentPath, cleanSearch, currentParams);
    if (score > bestScore) {
      bestScore = score;
      bestIdx = idx;
    }
  });
  return bestIdx;
}

function NavSearchSync({ onSearchChange }) {
  const searchParams = useSearchParams();
  const serialized = searchParams ? searchParams.toString() : '';
  useEffect(() => {
    onSearchChange(serialized);
  }, [serialized, onSearchChange]);
  return null;
}

// Desktop: multi-level dropdown (main menu -> sub menu -> sub-sub menu ...)
function DesktopNavSubMenu({ items, onItemClick }) {
  return (
    <ul className="nav-dropdown-list">
      {items.map((sub, idx) => {
        const children = Array.isArray(sub.sub_items)
          ? sub.sub_items.filter(child => child && child.label)
          : [];
        const hasChildren = children.length > 0;

        return (
          <li
            key={idx}
            className={`nav-dropdown-item${hasChildren ? ' nav-dropdown-item--parent' : ''}`}
            role="none"
          >
            <Link
              href={sub.url || '#'}
              className="nav-dropdown-link"
              role="menuitem"
              onClick={onItemClick}
            >
              <span>{sub.label}</span>
              <span className="nav-dropdown-arrow" aria-hidden="true">
                {hasChildren ? '\u203A' : '\u2192'}
              </span>
            </Link>
            {hasChildren && (
              <div className="nav-dropdown-submenu" role="menu">
                <DesktopNavSubMenu items={children} onItemClick={onItemClick} />
              </div>
            )}
          </li>
        );
      })}
    </ul>
  );
}

export function SiteHeader({ categories: initialCategories = [], navigationData = null }) {
  const pathname = usePathname();
  const router = useRouter();
  const { count: cartCount, openCart } = useCart();

  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [drawerLoaded, setDrawerLoaded] = useState(false);
  const [expandedMobileItem, setExpandedMobileItem] = useState(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [searchStr, setSearchStr] = useState('');
  const [clickedNavIdx, setClickedNavIdx] = useState(null);
  const [closedMenuIdx, setClosedMenuIdx] = useState(null);

  // Close drawers and blur leftover nav focus on route/query change
  useEffect(() => {
    setMobileDrawerOpen(false);
    setExpandedMobileItem(null);
  }, [pathname, searchStr]);

  // Handle ESC key to close drawer and desktop dropdown
  useEffect(() => {
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        setMobileDrawerOpen(false);
        if (typeof document !== 'undefined' && document.activeElement?.blur) {
          document.activeElement.blur();
        }
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleDesktopNavClick = (idx, e) => {
    e?.currentTarget?.blur?.();
    if (typeof document !== 'undefined' && document.activeElement?.blur) {
      document.activeElement.blur();
    }
    setClickedNavIdx(idx);
    setClosedMenuIdx(idx);
  };

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (searchQuery.trim()) {
      router.push(`/shop?search=${encodeURIComponent(searchQuery.trim())}`);
    }
  };

  // Dynamic CMS navigation items from database (only related data, no static forced Home link)
  const rawNavItems = (navigationData?.items && Array.isArray(navigationData.items) && navigationData.items.length > 0)
    ? navigationData.items
    : defaultNavItems;
  const primaryNavItems = useMemo(() => normalizeNavItems(rawNavItems), [rawNavItems]);
  const activeNavIndex = useMemo(
    () => resolveActiveNavIndex(primaryNavItems, pathname, searchStr, clickedNavIdx),
    [primaryNavItems, pathname, searchStr, clickedNavIdx]
  );

  const brandLogoUrl = navigationData?.logo_url || '/assets/brand-logo.png';
  const searchPlaceholder = navigationData?.search_placeholder || 'Search for bags, jewellery, shoes, water bottles...';

  return (
    <>
      <Suspense fallback={null}>
        <NavSearchSync onSearchChange={setSearchStr} />
      </Suspense>
      <header className="site-header">
        <div className="container header-row">
          {/* Top Line for Mobile (Flex 3-Item Layout) */}
          <div className="header-top-bar">
            {/* Left: Hamburger Menu Button */}
            <button
              type="button"
              className="mobile-menu-btn"
              aria-label="Open mobile navigation"
              onClick={() => {
                setDrawerLoaded(true);
                setMobileDrawerOpen(prev => !prev);
              }}
            >
              <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2">
                <line x1="3" y1="12" x2="21" y2="12" />
                <line x1="3" y1="6" x2="21" y2="6" />
                <line x1="3" y1="18" x2="21" y2="18" />
              </svg>
            </button>

            {/* Center: Brand Logo Lockup */}
            <div className="brand-wrap">
              <Link href="/" className="brand-link" aria-label="NP Grand Shopping Home">
                <SmartImage src={brandLogoUrl} alt="NP GRAND SHOPPING" width={120} height={48} sizes="120px" priority className="brand-logo-img" />
                <span className="brand-title-wrap">
                  <span className="brand-title-grand">GRAND</span>
                  <span className="brand-title-shopping">SHOPPING</span>
                </span>
              </Link>
            </div>

            {/* Right: Action Utilities */}
            <div className="header-utilities">
              <Link
                href="/account"
                className="header-util-btn"
                title="My Account"
                onMouseEnter={() => {
                  if (process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true') {
                    import('../../lib/recaptcha').then((m) => m.preloadRecaptcha()).catch(() => {});
                  }
                }}
                onFocus={() => {
                  if (process.env.NEXT_PUBLIC_RECAPTCHA_ENABLED === 'true') {
                    import('../../lib/recaptcha').then((m) => m.preloadRecaptcha()).catch(() => {});
                  }
                }}
              >
                <div className="header-util-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2" />
                    <circle cx="12" cy="7" r="4" />
                  </svg>
                </div>
                <span className="header-util-label">My Account</span>
              </Link>

              <button
                type="button"
                className="header-util-btn"
                title="Cart"
                onClick={openCart}
                style={{ background: 'none', border: 'none', cursor: 'pointer' }}
              >
                <div className="header-util-icon-wrap">
                  <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
                    <circle cx="9" cy="21" r="1" />
                    <circle cx="20" cy="21" r="1" />
                    <path d="M1 1h4l2.68 13.39a2 2 0 0 0 2 1.61h9.72a2 2 0 0 0 2-1.61L23 6H6" />
                  </svg>
                  <CartCountBadge count={cartCount} />
                </div>
                <span className="header-util-label">Cart</span>
              </button>
            </div>
          </div>

          {/* Center / Row 2: Wide Search Bar Pill */}
          <form className="header-search" role="search" onSubmit={handleSearchSubmit}>
            <div className="header-search__box">
              <span className="header-search__icon-left" aria-hidden="true">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#6b7280" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <circle cx="11" cy="11" r="8" />
                  <line x1="21" y1="21" x2="16.65" y2="16.65" />
                </svg>
              </span>
              <input
                type="search"
                className="header-search__input"
                placeholder={searchPlaceholder}
                aria-label="Search catalog"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
              <button type="submit" className="header-search__submit" aria-label="Search">
                <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="#111827" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M3 7V5a2 2 0 0 1 2-2h2" />
                  <path d="M17 3h2a2 2 0 0 1 2 2v2" />
                  <path d="M21 17v2a2 2 0 0 1-2 2h-2" />
                  <path d="M7 21H5a2 2 0 0 1-2-2v-2" />
                </svg>
              </button>
            </div>
          </form>
        </div>

        {/* Primary Navigation Strip */}
        <nav className="primary-nav" aria-label="Primary product categories">
          <div className="container primary-nav__inner">
            <ul className="primary-nav__list">
              {primaryNavItems.map((item, idx) => {
                const isActive = activeNavIndex === idx;
                const hasSub = Array.isArray(item.sub_items) && item.sub_items.length > 0;
                const isDropdownClosed = closedMenuIdx === idx;
                return (
                  <li
                    key={idx}
                    className={`nav-item-wrap ${hasSub ? 'nav-item-has-dropdown' : ''}${isDropdownClosed ? ' is-dropdown-closed' : ''}`}
                    onMouseEnter={() => {
                      if (closedMenuIdx !== null && closedMenuIdx !== idx) {
                        setClosedMenuIdx(null);
                      }
                    }}
                    onMouseLeave={() => {
                      if (closedMenuIdx === idx) setClosedMenuIdx(null);
                    }}
                  >
                    <Link
                      href={item.url}
                      className={`nav-link ${isActive ? 'is-active' : ''}`}
                      onClick={(e) => handleDesktopNavClick(idx, e)}
                      style={{
                        display: 'inline-flex',
                        flexDirection: 'row',
                        alignItems: 'center',
                        justifyContent: 'center',
                        gap: '4px',
                        whiteSpace: 'nowrap'
                      }}
                    >
                      <span style={{ whiteSpace: 'nowrap' }}>{item.label}</span>
                      {hasSub && (
                        <svg
                          className="nav-dropdown-chevron"
                          viewBox="0 0 24 24"
                          width="11"
                          height="11"
                          fill="none"
                          stroke="currentColor"
                          strokeWidth="2.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          aria-hidden="true"
                          style={{
                            display: 'inline-block',
                            verticalAlign: 'middle',
                            flexShrink: 0,
                            marginLeft: '2px',
                            marginTop: '1px'
                          }}
                        >
                          <polyline points="6 9 12 15 18 9" />
                        </svg>
                      )}
                    </Link>

                    {/* Submenu Dropdown Popover (supports nested sub-items) */}
                    {hasSub && (
                      <div className="nav-dropdown-menu" role="menu">
                        <DesktopNavSubMenu
                          items={item.sub_items}
                          onItemClick={(e) => handleDesktopNavClick(idx, e)}
                        />
                      </div>
                    )}
                  </li>
                );
              })}
            </ul>
          </div>
        </nav>
      </header>

      {/* Lazy-loaded Mobile Side Popover Drawer */}
      {(drawerLoaded || mobileDrawerOpen) && (
        <MobileNavDrawer
          isOpen={mobileDrawerOpen}
          onClose={() => setMobileDrawerOpen(false)}
          brandLogoUrl={brandLogoUrl}
          primaryNavItems={primaryNavItems}
          activeNavIndex={activeNavIndex}
          expandedMobileItem={expandedMobileItem}
          setExpandedMobileItem={setExpandedMobileItem}
          onSelectNav={(idx) => {
            setClickedNavIdx(idx);
            setMobileDrawerOpen(false);
            setExpandedMobileItem(null);
          }}
        />
      )}
    </>
  );
}

export default SiteHeader;
