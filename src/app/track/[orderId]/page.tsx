import React from 'react';
import { TrackOrderClient } from '@/components/track-order-client';

export const metadata = {
  title: 'Live Delivery Tracking — KaryaFlow',
};

export default async function TrackOrderPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderId: string }>;
  searchParams: Promise<{ tenantId?: string; token?: string; role?: string }>;
}) {
  const { orderId } = await params;
  const sp = await searchParams;
  return (
    <TrackOrderClient
      orderId={orderId}
      tenantId={sp.tenantId || 'sri-laxmi-rice-mill'}
      token={sp.token || ''}
      requestedDriverView={sp.role === 'driver'}
    />
  );
}
