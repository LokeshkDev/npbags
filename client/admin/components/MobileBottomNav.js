'use client';

import React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Icon } from './Icons';
import { useSidebar } from '../lib/sidebar-context';
import { useAdminAuth } from '../lib/auth';
import { prefetchAdminRoute } from '../lib/api';

export const MobileBottomNav = React.memo(function MobileBottomNav() {
  const pathname = usePathname() || '';
  const { openMobileSidebar, isMobileOpen } = useSidebar();
  const { adminUser } = useAdminAuth();

  const isSuperAdmin = Boolean(
    adminUser && adminUser.role === 'admin' && (!adminUser.branch_id || Number(adminUser.branch_id) <= 1)
  );
  const allowedSet = new Set(Array.isArray(adminUser?.allowed_menus) ? adminUser.allowed_menus : []);
  const canSee = (key) => isSuperAdmin || allowedSet.has(key);

  const items = [
    { key: 'dashboard', label: 'Home', href: '/dashboard', icon: 'home' },
    { key: 'orders', label: 'Orders', href: '/orders', icon: 'order' },
    { key: 'products', label: 'Products', href: '/products', icon: 'bag' },
    { key: 'vendors', label: 'Vendors', href: '/vendors', icon: 'vendor' }
  ].filter((it) => !adminUser || canSee(it.key));

  return (
    <nav className="mobile-bottom-nav" aria-label="Primary mobile navigation">
      {items.map((item) => {
        const isActive =
          !isMobileOpen &&
          (pathname === item.href || (item.href !== '/dashboard' && pathname.startsWith(item.href)));
        return (
          <Link
            key={item.key}
            href={item.href}
            prefetch={true}
            onTouchStart={() => prefetchAdminRoute(item.href)}
            className={`mobile-bottom-nav__item ${isActive ? 'is-active' : ''}`}
          >
            <Icon name={item.icon} size={20} strokeWidth={isActive ? 2.4 : 2} />
            <span>{item.label}</span>
          </Link>
        );
      })}
      <button
        type="button"
        onClick={openMobileSidebar}
        className={`mobile-bottom-nav__item ${isMobileOpen ? 'is-active' : ''}`}
        aria-label="Open full navigation menu"
      >
        <Icon name="menu" size={20} strokeWidth={2.2} />
        <span>Menu</span>
      </button>
    </nav>
  );
});

export default MobileBottomNav;
