import type { Metadata } from 'next';
import './globals.css';

export const metadata: Metadata = {
  title: 'KaryaFlow — WhatsApp Agents That Actually Do the Work',
  description:
    'Multi-tenant WhatsApp AI agents platform built for real business workflows: multilingual voice orders, owner approvals, stock updates, driver alerts, and PDF bills with UPI QR.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en">
      <head>
        <link rel="preconnect" href="https://fonts.googleapis.com" />
        <link rel="preconnect" href="https://fonts.gstatic.com" crossOrigin="anonymous" />
        <link
          href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap"
          rel="stylesheet"
        />
      </head>
      <body className="font-sans antialiased bg-white text-[#0F172A] selection:bg-[#E7F8EE] selection:text-[#0B733F]">
        {children}
      </body>
    </html>
  );
}
