'use client';

import React, { useState, useEffect } from 'react';
import dynamic from 'next/dynamic';
import { AdminAuthProvider } from '../lib/auth';
import { SidebarProvider } from '../lib/sidebar-context';
import { POSModalProvider, usePOSModal } from '../lib/pos-modal-context';

const POSBillingModal = dynamic(() => import('./POSBillingModal'), {
  ssr: false,
  loading: () => null
});

function LazyPOSBillingModal() {
  const { isPOSOpen } = usePOSModal();
  const [hasOpened, setHasOpened] = useState(false);

  useEffect(() => {
    if (isPOSOpen && !hasOpened) setHasOpened(true);
  }, [isPOSOpen, hasOpened]);

  if (!hasOpened && !isPOSOpen) return null;
  return <POSBillingModal />;
}

export function AdminProviders({ children }) {
  return (
    <AdminAuthProvider>
      <SidebarProvider>
        <POSModalProvider>
          {children}
          <LazyPOSBillingModal />
        </POSModalProvider>
      </SidebarProvider>
    </AdminAuthProvider>
  );
}

export default AdminProviders;
