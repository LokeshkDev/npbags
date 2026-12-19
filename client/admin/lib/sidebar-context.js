'use client';

import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';

const SidebarContext = createContext({
  isCollapsed: true,
  toggleSidebar: () => {},
  setIsCollapsed: () => {},
  isMobileOpen: false,
  openMobileSidebar: () => {},
  closeMobileSidebar: () => {},
  toggleMobileSidebar: () => {}
});

export function SidebarProvider({ children }) {
  const [isCollapsed, setIsCollapsed] = useState(true);
  const [isMobileOpen, setIsMobileOpen] = useState(false);

  useEffect(() => {
    try {
      const stored = localStorage.getItem('npgrand_admin_sidebar_collapsed');
      if (stored !== null) {
        setIsCollapsed(stored === 'true');
      } else {
        setIsCollapsed(true);
      }
    } catch (e) {}
  }, []);

  const toggleSidebar = useCallback(() => {
    setIsCollapsed(prev => {
      const next = !prev;
      try {
        localStorage.setItem('npgrand_admin_sidebar_collapsed', String(next));
      } catch (e) {}
      return next;
    });
  }, []);

  const openMobileSidebar = useCallback(() => setIsMobileOpen(true), []);
  const closeMobileSidebar = useCallback(() => setIsMobileOpen(false), []);
  const toggleMobileSidebar = useCallback(() => setIsMobileOpen(prev => !prev), []);

  useEffect(() => {
    if (!isMobileOpen) return;
    const onKey = (e) => {
      if (e.key === 'Escape') setIsMobileOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isMobileOpen]);

  return (
    <SidebarContext.Provider
      value={{
        isCollapsed,
        toggleSidebar,
        setIsCollapsed,
        isMobileOpen,
        openMobileSidebar,
        closeMobileSidebar,
        toggleMobileSidebar
      }}
    >
      {children}
    </SidebarContext.Provider>
  );
}

export function useSidebar() {
  return useContext(SidebarContext);
}

