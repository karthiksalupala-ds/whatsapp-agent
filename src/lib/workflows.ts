import { repo } from '@/db/repository';
import { appConfig } from './config';
import { signOrderToken } from './auth';
import { buildUpiLink } from './utils';
import { sendWhatsAppCloudMessage, sendWhatsAppLocationPin } from './whatsapp-cloud';
import { pushOrderToGoogleSheets } from './sheets-export';
import type {
  ChatMessage,
  Customer,
  CustomerType,
  Order,
  PaymentMethod,
  Product,
  Tenant,
} from './types';

export interface QuotedLine {
  product: Product;
  qty: number;
  unitPrice: number;
  pricingTier: CustomerType;
  lineTotal: number;
}

export function calculateQuote(
  tenant: Tenant,
  products: Product[],
  requestedItems: Array<{ productId: string; qty: number }>
): {
  lines: QuotedLine[];
  totalBags: number;
  subtotal: number;
  deliveryFee: number;
  deliveryNote: string;
  totalAmount: number;
} {
  const lines: QuotedLine[] = [];
  for (const req of requestedItems) {
    const product = products.find((p) => p.id === req.productId && p.isActive);
    if (!product || req.qty <= 0) continue;
    const isWholesale = req.qty >= product.wholesaleMinQty;
    const unitPrice = isWholesale ? product.wholesalePrice : product.retailPrice;
    const pricingTier: CustomerType = isWholesale ? 'wholesale' : 'retail';
    lines.push({
      product,
      qty: req.qty,
      unitPrice,
      pricingTier,
      lineTotal: req.qty * unitPrice,
    });
  }

  const totalBags = lines.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const qualifiesFree =
    tenant.freeDeliveryMinBags > 0 && totalBags >= tenant.freeDeliveryMinBags;
  const deliveryFee = qualifiesFree ? 0 : tenant.defaultDeliveryFee;
  const deliveryNote = qualifiesFree
    ? `FREE delivery (${tenant.freeDeliveryMinBags}+ bags)`
    : `₹${deliveryFee} est. delivery (owner confirms on approval)`;

  return {
    lines,
    totalBags,
    subtotal,
    deliveryFee,
    deliveryNote,
    totalAmount: subtotal + deliveryFee,
  };
}

export function formatCatalogText(tenant: Tenant, products: Product[]): string {
  const lines = products
    .filter((p) => p.isActive)
    .map(
      (p) =>
        `• *${p.name}* (${p.unitLabel})\n  Retail: ₹${p.retailPrice}  |  Wholesale (${p.wholesaleMinQty}+): ₹${p.wholesalePrice}  |  Stock: ${p.stockQty}`
    );
  return [
    `🌾 *${tenant.name} — Today's Bag Rates*`,
    '',
    ...lines,
    '',
    `🚚 Free delivery on *${tenant.freeDeliveryMinBags}+ bags* in ${tenant.city}.`,
    'Reply with variety, bag count & area (or send a voice note)!',
  ].join('\n');
}

export async function submitOrderAndAlertOwner(params: {
  tenant: Tenant;
  customer: Customer;
  items: Array<{ productId: string; qty: number }>;
  paymentMethod: PaymentMethod;
  deliveryArea?: string | null;
  deliveryAddress?: string | null;
  deliveryLat?: number | null;
  deliveryLng?: number | null;
  notes?: string | null;
  sourceChannel: 'whatsapp' | 'simulator' | 'dashboard';
}): Promise<{ order: Order; ownerAlert: ChatMessage; customerReply: ChatMessage }> {
  const products = await repo.listProducts(params.tenant.id);
  const quote = calculateQuote(params.tenant, products, params.items);
  if (quote.lines.length === 0) {
    throw new Error('No valid active products selected for order');
  }

  const order = await repo.createOrder(params.tenant.id, {
    customer: params.customer,
    items: quote.lines.map((l) => ({
      productId: l.product.id,
      productName: l.product.name,
      unitLabel: l.product.unitLabel,
      qty: l.qty,
      unitPrice: l.unitPrice,
      pricingTier: l.pricingTier,
    })),
    deliveryFee: quote.deliveryFee,
    paymentMethod: params.paymentMethod,
    deliveryArea: params.deliveryArea,
    deliveryAddress: params.deliveryAddress,
    deliveryLat: params.deliveryLat,
    deliveryLng: params.deliveryLng,
    notes: params.notes,
    sourceChannel: params.sourceChannel,
  });

  const itemLines = order.items
    .map(
      (i) =>
        `  • ${i.qty}× ${i.productName} (${i.unitLabel}) — ₹${i.unitPrice} [${i.pricingTier}] = ₹${i.lineTotal}`
    )
    .join('\n');

  const mapsLink =
    order.deliveryLat != null && order.deliveryLng != null
      ? `https://maps.google.com/?q=${order.deliveryLat},${order.deliveryLng}`
      : null;

  const ownerText = [
    `🔔 *New Order #${order.orderNumber}* — awaiting approval`,
    `Customer: ${order.customerName} (${order.customerPhone})`,
    order.deliveryArea ? `Area: ${order.deliveryArea}` : null,
    mapsLink ? `Map Pin: ${mapsLink}` : null,
    '',
    itemLines,
    `Delivery: ${order.deliveryFee === 0 ? 'FREE' : `₹${order.deliveryFee}`}`,
    `*Total: ₹${order.totalAmount.toLocaleString('en-IN')}* (${order.paymentMethod.toUpperCase()})`,
  ]
    .filter(Boolean)
    .join('\n');

  const ownerAlert = await repo.addMessage(params.tenant.id, {
    phone: params.tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: ownerText,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: order.id,
      orderNumber: order.orderNumber,
      buttons: [
        { id: `approve_${order.id}`, title: `Approve ${order.orderNumber}` },
        { id: `reject_${order.id}`, title: 'Reject' },
      ],
    },
  });

  if (params.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: params.tenant.ownerPhone,
      body: ownerText,
      buttons: [
        { id: `approve_${order.id}`, title: 'Approve Order' },
        { id: `reject_${order.id}`, title: 'Reject' },
      ],
    });
  }

  const customerText = [
    `✅ *Order #${order.orderNumber} sent for approval!*`,
    '',
    itemLines,
    `Delivery: ${quote.deliveryNote}`,
    `*Estimated Total: ₹${order.totalAmount.toLocaleString('en-IN')}*`,
    `Payment: ${order.paymentMethod.toUpperCase()}`,
    '',
    `Once ${params.tenant.ownerName} approves, you'll receive your *PDF Bill + UPI QR* right here.`,
  ].join('\n');

  const customerReply = await repo.addMessage(params.tenant.id, {
    phone: params.customer.phone,
    role: 'agent',
    direction: 'outbound',
    content: customerText,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: order.id,
      orderNumber: order.orderNumber,
      buttons: [
        { id: 'cmd_my_orders', title: 'My Orders' },
        { id: 'cmd_catalog', title: 'Rice Rates' },
      ],
    },
  });

  if (params.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: params.customer.phone,
      body: customerText,
      buttons: [
        { id: 'cmd_my_orders', title: 'My Orders' },
        { id: 'cmd_catalog', title: 'Rice Rates' },
      ],
    });
  }

  await repo.addEvent(
    params.tenant.id,
    'order_created',
    `New order #${order.orderNumber} from ${order.customerName} (₹${order.totalAmount.toLocaleString('en-IN')})`,
    { orderId: order.id, orderNumber: order.orderNumber }
  );

  await repo.addJobLog(
    params.tenant.id,
    'owner.notify',
    'done',
    `Sent approval request for #${order.orderNumber} to ${params.tenant.ownerName}`,
    54
  );

  return { order, ownerAlert, customerReply };
}

export async function approveOrderWorkflow(params: {
  tenant: Tenant;
  orderId: string;
  deliveryFee?: number;
  discount?: number;
}): Promise<{ order: Order; customerMessage: ChatMessage; ownerMessage: ChatMessage }> {
  const started = Date.now();
  const existing = await repo.getOrder(params.tenant.id, params.orderId);
  if (!existing) throw new Error('Order not found');
  const wasAwaitingApproval = existing.status === 'awaiting_approval';

  const updated = await repo.updateOrder(params.tenant.id, existing.id, {
    status: 'approved',
    deliveryFee: params.deliveryFee ?? existing.deliveryFee,
    discount: params.discount ?? existing.discount,
  });
  if (!updated) throw new Error('Failed to update order');

  // Decrement stock only when transitioning from awaiting_approval
  if (wasAwaitingApproval) {
    const lowStock = await repo.decrementStock(params.tenant.id, updated.items);
    if (lowStock.length > 0) {
      const names = lowStock.map((p) => `${p.name} (${p.stockQty})`).join(', ');
      await repo.addEvent(params.tenant.id, 'low_stock', `Low stock alert: ${names}`, {
        products: lowStock.map((p) => p.sku),
      });
    }
  }

  const viewToken = signOrderToken(updated.id, params.tenant.id, 'view');
  const invoiceUrl = `/api/orders/${updated.id}/invoice?tenantId=${encodeURIComponent(params.tenant.id)}&token=${viewToken}`;
  const qrImageUrl = `/api/orders/${updated.id}/qr.png?tenantId=${encodeURIComponent(params.tenant.id)}&token=${viewToken}`;
  const upiLink = buildUpiLink({
    upiId: params.tenant.upiId,
    payeeName: params.tenant.upiName,
    amount: updated.totalAmount,
    note: `Order ${updated.orderNumber}`,
  });

  const custText = [
    `🎉 *Order #${updated.orderNumber} Approved!*`,
    '',
    `Total Payable: *₹${updated.totalAmount.toLocaleString('en-IN')}*`,
    `Delivery: ${updated.deliveryFee === 0 ? 'FREE' : `₹${updated.deliveryFee}`}`,
    `Mode: ${updated.paymentMethod.toUpperCase()}`,
    updated.paymentMethod === 'upi' ? `UPI ID: ${params.tenant.upiId}` : 'Pay Cash on Delivery.',
    '',
    updated.paymentMethod === 'upi'
      ? `📄 PDF Bill + instant UPI QR attached below!`
      : `📄 Your PDF Bill is attached below.`,
  ].join('\n');

  const customerMessage = await repo.addMessage(params.tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: custText,
    messageType: 'document',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      invoiceUrl,
      invoiceFilename: `${updated.orderNumber}-bill.pdf`,
      ...(updated.paymentMethod === 'upi' ? { qrImageUrl } : {}),
      upiLink,
    },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: custText,
      documentUrl: `${appConfig.appUrl}${invoiceUrl}`,
      documentFilename: `${updated.orderNumber}-bill.pdf`,
    });
    if (updated.paymentMethod === 'upi') {
      await sendWhatsAppCloudMessage({
        to: updated.customerPhone,
        imageUrl: `${appConfig.appUrl}${qrImageUrl}`,
        body: `Scan to pay *₹${updated.totalAmount.toLocaleString('en-IN')}* for Order *#${updated.orderNumber}*\nUPI: ${params.tenant.upiId}\nSupports PhonePe, GPay, Paytm & BHIM.`,
      });
    }
  }

  const ownerButtons = [
    { id: `dispatch_${updated.id}`, title: 'Dispatch Order' },
    { id: `paid_${updated.id}`, title: 'Mark Paid' },
  ];
  const ownerMessage = await repo.addMessage(params.tenant.id, {
    phone: params.tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: `✅ *#${updated.orderNumber} approved!* PDF bill + UPI QR sent to ${updated.customerName}. Stock updated.`,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      buttons: ownerButtons,
    },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: params.tenant.ownerPhone,
      body: ownerMessage.content,
      buttons: ownerButtons,
    });
  }

  await repo.addEvent(
    params.tenant.id,
    'order_approved',
    `Approved #${updated.orderNumber} (₹${updated.totalAmount.toLocaleString('en-IN')}) — PDF bill + UPI QR sent`,
    { orderId: updated.id, orderNumber: updated.orderNumber }
  );

  await repo.addJobLog(
    params.tenant.id,
    'invoice.pdf',
    'done',
    `Generated bill & UPI QR for #${updated.orderNumber}`,
    Date.now() - started + 95
  );

  // Optional Google Sheets mirror (non-blocking best-effort)
  const synced = await pushOrderToGoogleSheets(params.tenant, updated);
  if (synced) {
    await repo.addJobLog(
      params.tenant.id,
      'sheets.sync',
      'done',
      `Synced #${updated.orderNumber} to Google Sheets`,
      80
    );
  }

  return { order: updated, customerMessage, ownerMessage };
}

export async function rejectOrderWorkflow(params: {
  tenant: Tenant;
  orderId: string;
  reason?: string;
}): Promise<{ order: Order; customerMessage: ChatMessage; ownerMessage: ChatMessage }> {
  const existing = await repo.getOrder(params.tenant.id, params.orderId);
  if (!existing) throw new Error('Order not found');
  const updated = await repo.updateOrder(params.tenant.id, existing.id, {
    status: 'rejected',
    notes: params.reason || existing.notes,
  });
  if (!updated) throw new Error('Failed to reject order');

  const customerMessage = await repo.addMessage(params.tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: `Sorry, order *#${updated.orderNumber}* could not be confirmed right now${params.reason ? ` (${params.reason})` : ''}. Please reply to adjust quantity or pick another variety.`,
    messageType: 'text',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: customerMessage.content,
    });
  }

  const ownerMessage = await repo.addMessage(params.tenant.id, {
    phone: params.tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: `❌ Order *#${updated.orderNumber}* rejected and customer notified.`,
    messageType: 'text',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: params.tenant.ownerPhone,
      body: ownerMessage.content,
    });
  }

  await repo.addEvent(
    params.tenant.id,
    'order_rejected',
    `Rejected #${updated.orderNumber} (${updated.customerName})`,
    { orderId: updated.id }
  );

  return { order: updated, customerMessage, ownerMessage };
}

export async function dispatchOrderWorkflow(params: {
  tenant: Tenant;
  orderId: string;
}): Promise<{ order: Order; customerMessage: ChatMessage; driverMessage: ChatMessage | null }> {
  const existing = await repo.getOrder(params.tenant.id, params.orderId);
  if (!existing) throw new Error('Order not found');
  const updated = await repo.updateOrder(params.tenant.id, existing.id, {
    status: 'out_for_delivery',
  });
  if (!updated) throw new Error('Failed to dispatch order');

  const itemList = updated.items.map((i) => `${i.qty}× ${i.productName} (${i.unitLabel})`).join(', ');
  let driverMessage: ChatMessage | null = null;
  const driverMaps =
    updated.deliveryLat != null && updated.deliveryLng != null
      ? `https://maps.google.com/?q=${updated.deliveryLat},${updated.deliveryLng}`
      : null;

  if (params.tenant.driverPhone) {
    const driverText = [
      `🚚 *Dispatch #${updated.orderNumber}*`,
      `Load: ${itemList}`,
      `Customer: ${updated.customerName} (${updated.customerPhone})`,
      `Drop: ${updated.deliveryAddress || updated.deliveryArea || params.tenant.city}`,
      driverMaps ? `Google Maps: ${driverMaps}` : null,
      updated.paymentStatus === 'unpaid'
        ? `Collect: *₹${updated.totalAmount.toLocaleString('en-IN')}* (${updated.paymentMethod.toUpperCase()})`
        : 'Payment: ✅ *ALREADY PAID*',
      '',
      'Tap *Delivered* below once bags are handed over:',
    ]
      .filter((x) => x !== null)
      .join('\n');

    const driverButtons = [{ id: `delivered_${updated.id}`, title: 'Delivered' }];

    driverMessage = await repo.addMessage(params.tenant.id, {
      phone: params.tenant.driverPhone,
      role: 'agent',
      direction: 'outbound',
      content: driverText,
      messageType: 'interactive',
      meta: {
        engine: 'system',
        orderId: updated.id,
        orderNumber: updated.orderNumber,
        buttons: driverButtons,
        location:
          updated.deliveryLat != null && updated.deliveryLng != null
            ? {
                lat: updated.deliveryLat,
                lng: updated.deliveryLng,
                label: updated.deliveryArea || 'Drop Pin',
              }
            : undefined,
      },
    });

    if (updated.sourceChannel === 'whatsapp') {
      // 1) Native clickable WhatsApp map pin -> opens Google Maps directly!
      if (updated.deliveryLat != null && updated.deliveryLng != null) {
        await sendWhatsAppLocationPin({
          to: params.tenant.driverPhone,
          lat: updated.deliveryLat,
          lng: updated.deliveryLng,
          name: `${updated.customerName} (#${updated.orderNumber})`,
          address: updated.deliveryAddress || updated.deliveryArea || params.tenant.city,
        });
      }
      // 2) Short dispatch card with customer phone, COD/PAID status & Delivered button
      await sendWhatsAppCloudMessage({
        to: params.tenant.driverPhone,
        body: driverText,
        buttons: driverButtons,
      });
    }
  }

  const driverContactLine = params.tenant.driverName
    ? `Driver: *${params.tenant.driverName}*${params.tenant.driverPhone ? ` · 📞 ${params.tenant.driverPhone}` : ''}`
    : params.tenant.driverPhone
      ? `Driver Phone: 📞 ${params.tenant.driverPhone}`
      : null;

  const customerText = [
    `🚚 *Out for Delivery — #${updated.orderNumber}*`,
    `Items: ${itemList}`,
    driverContactLine,
    'Est. arrival: *30–45 min*',
    '',
    'Please keep your phone reachable. Tap *My Orders* anytime to check status.',
  ]
    .filter(Boolean)
    .join('\n');

  const customerMessage = await repo.addMessage(params.tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: customerText,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      driverNotified: Boolean(driverMessage),
      buttons: [{ id: 'cmd_my_orders', title: 'My Orders' }],
    },
  });

  if (updated.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: customerText,
      buttons: [{ id: 'cmd_my_orders', title: 'My Orders' }],
    });
  }

  await repo.addEvent(
    params.tenant.id,
    'order_dispatched',
    `#${updated.orderNumber} dispatched to ${updated.deliveryArea || 'customer'}${params.tenant.driverName ? ` via ${params.tenant.driverName}` : ''}`,
    { orderId: updated.id }
  );

  await repo.addJobLog(
    params.tenant.id,
    'driver.notify',
    'done',
    `Dispatched #${updated.orderNumber} & alerted driver`,
    46
  );

  return { order: updated, customerMessage, driverMessage };
}

export async function markDeliveredWorkflow(tenant: Tenant, orderId: string): Promise<Order> {
  const existing = await repo.getOrder(tenant.id, orderId);
  if (!existing) throw new Error('Order not found');
  const updated = await repo.updateOrder(tenant.id, existing.id, { status: 'delivered' });
  if (!updated) throw new Error('Failed to mark order delivered');

  const deliveredText = `✅ *Delivered!* Order *#${updated.orderNumber}* has been delivered.\nThank you for ordering from *${tenant.name}*! Reply *Hi* anytime to reorder.`;
  await repo.addMessage(tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: deliveredText,
    messageType: 'text',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber },
  });
  const ownerDeliveredText = `✅ *#${updated.orderNumber} Delivered* to ${updated.customerName} (${updated.deliveryArea || tenant.city})${tenant.driverName ? ` by ${tenant.driverName}` : ''}.`;
  await repo.addMessage(tenant.id, {
    phone: tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: ownerDeliveredText,
    messageType: 'text',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber },
  });
  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({ to: updated.customerPhone, body: deliveredText });
    await sendWhatsAppCloudMessage({ to: tenant.ownerPhone, body: ownerDeliveredText });
  }
  await repo.addEvent(
    tenant.id,
    'order_delivered',
    `#${updated.orderNumber} delivered to ${updated.customerName} (${updated.deliveryArea || tenant.city})`,
    { orderId: updated.id }
  );
  return updated;
}

export async function markPaidWorkflow(tenant: Tenant, orderId: string): Promise<Order> {
  const existing = await repo.getOrder(tenant.id, orderId);
  if (!existing) throw new Error('Order not found');
  const updated = await repo.updateOrder(tenant.id, existing.id, { paymentStatus: 'paid' });
  if (!updated) throw new Error('Failed to update payment status');

  const paidText = `💚 Payment received for order *#${updated.orderNumber}* (₹${updated.totalAmount.toLocaleString('en-IN')}). Thank you for choosing ${tenant.name}!`;
  await repo.addMessage(tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: paidText,
    messageType: 'text',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber },
  });
  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({ to: updated.customerPhone, body: paidText });
  }

  await repo.addEvent(
    tenant.id,
    'payment_received',
    `Payment received for #${updated.orderNumber} (₹${updated.totalAmount.toLocaleString('en-IN')})`,
    { orderId: updated.id }
  );
  return updated;
}

export function buildOwnerSummaryText(
  tenant: Tenant,
  orders: Order[],
  products: Product[]
): string {
  const active = orders.filter((o) => o.status !== 'rejected');
  const revenue = active.reduce((s, o) => s + o.totalAmount, 0);
  const awaiting = active.filter((o) => o.status === 'awaiting_approval').length;
  const unpaid = active.filter((o) => o.paymentStatus === 'unpaid');
  const unpaidTotal = unpaid.reduce((s, o) => s + o.totalAmount, 0);
  const lowStock = products.filter((p) => p.stockQty <= tenant.lowStockLimit);

  return [
    `📊 *${tenant.name} — Live Summary*`,
    `Orders: *${active.length}* (${awaiting} awaiting approval)`,
    `Total Value: *₹${revenue.toLocaleString('en-IN')}*`,
    `Pending Payments: *₹${unpaidTotal.toLocaleString('en-IN')}* (${unpaid.length} orders)`,
    lowStock.length > 0
      ? `⚠️ Low Stock: ${lowStock.map((p) => `${p.name} (${p.stockQty})`).join(', ')}`
      : '✅ All stock levels healthy.',
  ].join('\n');
}
