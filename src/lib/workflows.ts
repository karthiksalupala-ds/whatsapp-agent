import { repo } from '@/db/repository';
import { appConfig } from './config';
import { signOrderToken } from './auth';
import {
  buildUpiLink,
  cleanDriverLabel,
  cleanProductDisplayName,
  formatIndianPhone,
} from './utils';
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
    if (!product || req.qty <= 0 || product.stockQty <= 0) continue;
    const clampedQty = Math.min(req.qty, product.stockQty);
    const isWholesale = clampedQty >= product.wholesaleMinQty;
    const unitPrice = isWholesale ? product.wholesalePrice : product.retailPrice;
    const pricingTier: CustomerType = isWholesale ? 'wholesale' : 'retail';
    lines.push({
      product,
      qty: clampedQty,
      unitPrice,
      pricingTier,
      lineTotal: clampedQty * unitPrice,
    });
  }

  const totalBags = lines.reduce((sum, l) => sum + l.qty, 0);
  const subtotal = lines.reduce((sum, l) => sum + l.lineTotal, 0);
  const qualifiesFree =
    tenant.freeDeliveryMinBags > 0 && totalBags >= tenant.freeDeliveryMinBags;
  const deliveryFee = qualifiesFree ? 0 : tenant.defaultDeliveryFee;
  const deliveryNote = qualifiesFree
    ? `FREE (${tenant.freeDeliveryMinBags}+ bags)`
    : `₹${deliveryFee.toLocaleString('en-IN')}`;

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
    .filter((p) => p.isActive && p.stockQty > 0)
    .map(
      (p) =>
        `• *${cleanProductDisplayName(p.name, p.unitLabel)}*\n  Retail: ₹${p.retailPrice.toLocaleString('en-IN')}  |  Wholesale (${p.wholesaleMinQty}+): ₹${p.wholesalePrice.toLocaleString('en-IN')}  |  ${p.stockQty} left`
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
        `• ${i.qty}× *${cleanProductDisplayName(i.productName, i.unitLabel)}* — ₹${i.lineTotal.toLocaleString('en-IN')}${i.pricingTier === 'wholesale' ? ' _wholesale_' : ''}`
    )
    .join('\n');

  const paymentLabel =
    order.paymentMethod === 'upi' ? 'UPI / Online' : 'Cash on Delivery';

  const mapsLink =
    order.deliveryLat != null && order.deliveryLng != null
      ? `https://maps.google.com/?q=${order.deliveryLat},${order.deliveryLng}`
      : null;

  const ownerText = [
    `🔔 *New Order #${order.orderNumber}* — awaiting approval`,
    `Customer: ${order.customerName} (${formatIndianPhone(order.customerPhone)})`,
    order.deliveryArea ? `Drop: ${order.deliveryArea}` : null,
    mapsLink ? `Map: ${mapsLink}` : null,
    '',
    itemLines,
    `Delivery: ${order.deliveryFee === 0 ? 'FREE' : `₹${order.deliveryFee.toLocaleString('en-IN')}`}`,
    `*Total: ₹${order.totalAmount.toLocaleString('en-IN')}* (${paymentLabel})`,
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
        { id: `approve_${order.id}`, title: 'Approve Order' },
        { id: `editfee_${order.id}`, title: 'Edit Fee' },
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
        { id: `editfee_${order.id}`, title: 'Edit Fee' },
        { id: `reject_${order.id}`, title: 'Reject' },
      ],
    });
  }

  const nextAfterApproval =
    order.paymentMethod === 'upi'
      ? `Once ${params.tenant.ownerName} approves, you'll receive your *PDF Bill & UPI QR* right here.`
      : `Once ${params.tenant.ownerName} approves, you'll receive your *PDF Bill* right here (pay cash on delivery).`;

  const customerText = [
    `✅ *Order #${order.orderNumber} sent for approval*`,
    '',
    itemLines,
    `Delivery: ${quote.deliveryNote}`,
    `*Total: ₹${order.totalAmount.toLocaleString('en-IN')}*`,
    `Payment: ${paymentLabel}`,
    order.deliveryArea ? `Address: ${order.deliveryArea}` : null,
    '',
    nextAfterApproval,
  ]
    .filter((x) => x !== null)
    .join('\n');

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

  const approvedItemLines = updated.items
    .map((i) => `• ${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`)
    .join('\n');
  const isUpi = updated.paymentMethod === 'upi';

  const custText = [
    `🎉 *Order #${updated.orderNumber} Confirmed!*`,
    '',
    approvedItemLines,
    `Delivery: ${updated.deliveryFee === 0 ? 'FREE' : `₹${updated.deliveryFee.toLocaleString('en-IN')}`}`,
    `*Total Payable: ₹${updated.totalAmount.toLocaleString('en-IN')}*`,
    `Payment: ${isUpi ? `UPI (${params.tenant.upiId})` : 'Cash on Delivery'}`,
    '',
    isUpi
      ? `📄 Your PDF bill is attached above — scan the UPI QR below to pay.`
      : `📄 Your PDF bill is attached above. Please keep cash ready on delivery.`,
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
      ...(isUpi ? { qrImageUrl } : {}),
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
    if (isUpi) {
      await sendWhatsAppCloudMessage({
        to: updated.customerPhone,
        imageUrl: `${appConfig.appUrl}${qrImageUrl}`,
        body: `Scan to pay *₹${updated.totalAmount.toLocaleString('en-IN')}* for *#${updated.orderNumber}*\nUPI: ${params.tenant.upiId}\nSupports PhonePe, GPay, Paytm & BHIM.`,
      });
    }
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: `We'll notify you as soon as your order leaves the mill.`,
      buttons: [
        { id: 'cmd_my_orders', title: 'My Orders' },
        { id: 'cmd_owner', title: 'Talk to Owner' },
      ],
    });
  }

  const ownerButtons = [
    { id: `dispatch_${updated.id}`, title: 'Dispatch Order' },
    { id: `paid_${updated.id}`, title: 'Mark Paid' },
  ];
  const ownerMessage = await repo.addMessage(params.tenant.id, {
    phone: params.tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: `✅ *#${updated.orderNumber} approved!* PDF bill${isUpi ? ' + UPI QR' : ''} sent to ${updated.customerName}. Stock updated.`,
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
    `Approved #${updated.orderNumber} (₹${updated.totalAmount.toLocaleString('en-IN')}) — PDF bill${isUpi ? ' + UPI QR' : ''} sent`,
    { orderId: updated.id, orderNumber: updated.orderNumber }
  );

  await repo.addJobLog(
    params.tenant.id,
    'invoice.pdf',
    'done',
    `Generated PDF bill${isUpi ? ' & UPI QR' : ''} for #${updated.orderNumber}`,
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

  const rejectButtons = [
    { id: 'cmd_catalog', title: 'Rice Rates' },
    { id: 'cmd_owner', title: 'Talk to Owner' },
  ];
  const customerMessage = await repo.addMessage(params.tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: `Sorry, order *#${updated.orderNumber}* could not be confirmed right now${params.reason ? ` (${params.reason})` : ''}.\n\nTap *Rice Rates* to pick another option or speak with our team.`,
    messageType: 'interactive',
    meta: { engine: 'system', orderId: updated.id, orderNumber: updated.orderNumber, buttons: rejectButtons },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: customerMessage.content,
      buttons: rejectButtons,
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

  const itemList = updated.items
    .map((i) => `${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`)
    .join(', ');
  let driverMessage: ChatMessage | null = null;
  const driverMaps =
    updated.deliveryLat != null && updated.deliveryLng != null
      ? `https://maps.google.com/?q=${updated.deliveryLat},${updated.deliveryLng}`
      : null;
  const safeAddress =
    updated.deliveryAddress && updated.deliveryAddress !== 'Shared WhatsApp pin'
      ? updated.deliveryAddress
      : updated.deliveryArea && updated.deliveryArea !== 'Shared Pin'
        ? updated.deliveryArea
        : 'Open map pin above';

  if (params.tenant.driverPhone) {
    const driverText = [
      `🚚 *Dispatch #${updated.orderNumber}*`,
      `Load: ${itemList}`,
      `Customer: ${updated.customerName} (${formatIndianPhone(updated.customerPhone)})`,
      `Drop: ${safeAddress}`,
      driverMaps ? `Google Maps: ${driverMaps}` : null,
      updated.paymentStatus === 'unpaid'
        ? `Collect: *₹${updated.totalAmount.toLocaleString('en-IN')}* (${updated.paymentMethod === 'upi' ? 'UPI' : 'Cash on Delivery'})`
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
                label: safeAddress,
              }
            : undefined,
      },
    });

    if (updated.sourceChannel === 'whatsapp') {
      if (updated.deliveryLat != null && updated.deliveryLng != null) {
        await sendWhatsAppLocationPin({
          to: params.tenant.driverPhone,
          lat: updated.deliveryLat,
          lng: updated.deliveryLng,
          name: `${updated.customerName} (#${updated.orderNumber})`,
          address: safeAddress,
        });
      }
      await sendWhatsAppCloudMessage({
        to: params.tenant.driverPhone,
        body: driverText,
        buttons: driverButtons,
      });
    }
  }

  const displayDriverName = cleanDriverLabel(params.tenant.driverName);
  const formattedDriverPhone = formatIndianPhone(params.tenant.driverPhone);
  const driverContactLine = formattedDriverPhone
    ? `Driver: *${displayDriverName}* · ${formattedDriverPhone}`
    : `Driver: *${displayDriverName}*`;
  const codReminder =
    updated.paymentMethod === 'cod' && updated.paymentStatus === 'unpaid'
      ? `Please keep *₹${updated.totalAmount.toLocaleString('en-IN')} cash* ready.`
      : 'Payment: ✅ *Paid*';

  const customerText = [
    `🚚 *Out for Delivery — #${updated.orderNumber}*`,
    itemList,
    driverContactLine,
    codReminder,
    'Expected arrival: *30–45 min*',
  ].join('\n');

  const dispatchCustButtons = [
    { id: 'cmd_my_orders', title: 'My Orders' },
    { id: 'cmd_owner', title: 'Talk to Owner' },
  ];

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
      buttons: dispatchCustButtons,
    },
  });

  if (updated.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: customerText,
      buttons: dispatchCustButtons,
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
  if (existing.status === 'delivered') return existing;
  const updated = await repo.updateOrder(tenant.id, existing.id, { status: 'delivered' });
  if (!updated) throw new Error('Failed to mark order delivered');

  const itemSummary = updated.items
    .map((i) => `${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`)
    .join(', ');
  const deliveredText = [
    `✅ *Delivered — #${updated.orderNumber}*`,
    itemSummary,
    updated.paymentStatus === 'paid'
      ? `Payment: ✅ Paid (₹${updated.totalAmount.toLocaleString('en-IN')})`
      : `Amount: ₹${updated.totalAmount.toLocaleString('en-IN')} (${updated.paymentMethod === 'cod' ? 'Cash on Delivery' : 'UPI'})`,
    '',
    `Thank you for ordering from *${tenant.name}*!`,
  ].join('\n');

  const deliveredCustButtons = [
    { id: 'cmd_reorder', title: 'Order Again' },
    { id: 'cmd_catalog', title: 'Rice Rates' },
    { id: 'cmd_owner', title: 'Talk to Owner' },
  ];

  await repo.addMessage(tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: deliveredText,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      buttons: deliveredCustButtons,
    },
  });

  const ownerDeliveredText = `✅ *#${updated.orderNumber} Delivered* to ${updated.customerName} (${itemSummary})${tenant.driverName ? ` by ${cleanDriverLabel(tenant.driverName)}` : ''}.`;
  const ownerDeliveredButtons =
    updated.paymentStatus === 'unpaid'
      ? [{ id: `paid_${updated.id}`, title: 'Mark Paid' }]
      : undefined;

  await repo.addMessage(tenant.id, {
    phone: tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: ownerDeliveredText,
    messageType: ownerDeliveredButtons ? 'interactive' : 'text',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      ...(ownerDeliveredButtons ? { buttons: ownerDeliveredButtons } : {}),
    },
  });

  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: deliveredText,
      buttons: deliveredCustButtons,
    });
    await sendWhatsAppCloudMessage({
      to: tenant.ownerPhone,
      body: ownerDeliveredText,
      buttons: ownerDeliveredButtons,
    });
  }
  await repo.addEvent(
    tenant.id,
    'order_delivered',
    `#${updated.orderNumber} delivered to ${updated.customerName}`,
    { orderId: updated.id }
  );
  return updated;
}

export async function markPaidWorkflow(tenant: Tenant, orderId: string): Promise<Order> {
  const existing = await repo.getOrder(tenant.id, orderId);
  if (!existing) throw new Error('Order not found');
  if (existing.paymentStatus === 'paid') return existing;
  const updated = await repo.updateOrder(tenant.id, existing.id, { paymentStatus: 'paid' });
  if (!updated) throw new Error('Failed to update payment status');

  const paidText = `💚 *Payment Received — #${updated.orderNumber}*\nAmount: *₹${updated.totalAmount.toLocaleString('en-IN')}*\n\nThank you for choosing *${tenant.name}*!`;
  const paidButtons = [
    { id: 'cmd_my_orders', title: 'My Orders' },
    { id: 'cmd_catalog', title: 'Rice Rates' },
  ];
  await repo.addMessage(tenant.id, {
    phone: updated.customerPhone,
    role: 'agent',
    direction: 'outbound',
    content: paidText,
    messageType: 'interactive',
    meta: {
      engine: 'system',
      orderId: updated.id,
      orderNumber: updated.orderNumber,
      buttons: paidButtons,
    },
  });
  if (existing.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: updated.customerPhone,
      body: paidText,
      buttons: paidButtons,
    });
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
