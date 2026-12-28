import type { Metadata } from 'next';
import { DashboardClient } from '@/components/dashboard-client';

export const metadata: Metadata = {
  title: 'Workspace & Simulator — KaryaFlow',
  description: 'Live multi-tenant dashboard and dual-phone WhatsApp simulator.',
};

export default function DashboardPage() {
  return <DashboardClient />;
}
