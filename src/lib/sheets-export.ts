import { appConfig } from './config';
import type { Order, Tenant } from './types';
import { csvEscape } from './utils';

export function buildOrdersCsv(orders: Order[]): string {
  const headers = [
    'Order Number',
    'Date',
    'Customer',
    'Phone',
    'Area',
    'Items',
    'Total Bags',
    'Subtotal (INR)',
    'Delivery Fee (INR)',
    'Total (INR)',
    'Status',
    'Payment Method',
    'Payment Status',
    'Channel',
  ];

  const rows = orders.map((o) => {
    const itemSummary = o.items
      .map((i) => `${i.qty}x ${i.productName} (${i.unitLabel} @ ₹${i.unitPrice})`)
      .join('; ');
    const totalBags = o.items.reduce((s, i) => s + i.qty, 0);
    return [
      o.orderNumber,
      o.createdAt,
      o.customerName,
      o.customerPhone,
      o.deliveryArea || '',
      itemSummary,
      totalBags,
      o.subtotal,
      o.deliveryFee,
      o.totalAmount,
      o.status,
      o.paymentMethod,
      o.paymentStatus,
      o.sourceChannel,
    ]
      .map(csvEscape)
      .join(',');
  });

  return [headers.join(','), ...rows].join('\n');
}

export async function pushOrderToGoogleSheets(tenant: Tenant, order: Order): Promise<boolean> {
  const url = tenant.sheetsWebhookUrl || appConfig.googleSheetsWebhookUrl;
  if (!url) return false;
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        tenantId: tenant.id,
        tenantName: tenant.name,
        orderNumber: order.orderNumber,
        customerName: order.customerName,
        customerPhone: order.customerPhone,
        deliveryArea: order.deliveryArea,
        items: order.items.map((i) => `${i.qty}x ${i.productName} (${i.unitLabel})`).join(', '),
        subtotal: order.subtotal,
        deliveryFee: order.deliveryFee,
        totalAmount: order.totalAmount,
        status: order.status,
        paymentMethod: order.paymentMethod,
        paymentStatus: order.paymentStatus,
        createdAt: order.createdAt,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}
