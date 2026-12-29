import { Hono, type Context } from 'hono';
import { handle } from 'hono/vercel';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { after } from 'next/server';
import { z } from 'zod';
import { repo } from '@/db/repository';
import { appConfig, getSystemHealth } from '@/lib/config';
import {
  PASSCODE_COOKIE_NAME,
  signPasscodeToken,
  verifyAuthCookie,
  verifyMetaWebhookSignature,
  verifyOrderToken,
  verifyPasscodeValue,
  type OrderTokenScope,
} from '@/lib/auth';
import { processInboundMessage } from '@/lib/agent-engine';
import {
  approveOrderWorkflow,
  dispatchOrderWorkflow,
  markDeliveredWorkflow,
  markPaidWorkflow,
  rejectOrderWorkflow,
} from '@/lib/workflows';
import {
  DEFAULT_MILL_COORDS,
  driverGpsSessionKey,
  estimateTempoEtaMinutes,
  haversineKm,
  type DriverGpsPoint,
} from '@/lib/tracking';
import { generateInvoicePdfBuffer } from '@/lib/invoice';
import QRCode from 'qrcode';
import { buildUpiLink } from '@/lib/utils';
import { buildOrdersCsv } from '@/lib/sheets-export';
import { downloadWhatsAppMedia, sendWhatsAppTypingIndicator } from '@/lib/whatsapp-cloud';
import { DEMO_CUSTOMER_PHONE, RICE_MILL_TENANT_ID, buildSeedState } from '@/db/seed-data';

export const runtime = 'nodejs';

const seenWebhookMsgIds = new Set<string>();
function isDuplicateMsgId(id: string): boolean {
  if (seenWebhookMsgIds.has(id)) return true;
  seenWebhookMsgIds.add(id);
  if (seenWebhookMsgIds.size > 500) {
    const first = seenWebhookMsgIds.values().next().value;
    if (first) seenWebhookMsgIds.delete(first);
  }
  return false;
}

const app = new Hono().basePath('/api');

function isAuthorized(c: Context): boolean {
  const token = getCookie(c, PASSCODE_COOKIE_NAME);
  return verifyAuthCookie(token);
}

function getOrderAccessScope(
  c: Context,
  orderId: string,
  tenantId: string,
  allowedScopes: OrderTokenScope[]
): 'admin' | OrderTokenScope | null {
  if (isAuthorized(c)) return 'admin';
  const token = c.req.query('token') || c.req.header('x-track-token');
  return verifyOrderToken(orderId, tenantId, token, allowedScopes);
}

function isHttpsRequest(c: Context): boolean {
  return (
    c.req.header('x-forwarded-proto') === 'https' ||
    c.req.url.startsWith('https://')
  );
}

// Public health check
app.get('/health', (c) => {
  return c.json({ ok: true, service: 'karyaflow', health: getSystemHealth() });
});

// Simple Phase 1–2 Dashboard Passcode Auth
app.get('/auth/me', (c) => {
  return c.json({
    authenticated: isAuthorized(c),
    passcodeRequired: appConfig.dashboardPasscode.length > 0,
  });
});

app.post('/auth/login', async (c) => {
  const body = await c.req.json().catch(() => ({}));
  const parsed = z.object({ passcode: z.string() }).safeParse(body);
  if (!parsed.success || !verifyPasscodeValue(parsed.data.passcode)) {
    return c.json({ ok: false, error: 'Incorrect passcode' }, 401);
  }
  setCookie(c, PASSCODE_COOKIE_NAME, signPasscodeToken(appConfig.dashboardPasscode), {
    httpOnly: true,
    sameSite: 'Lax',
    secure: isHttpsRequest(c),
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
  return c.json({ ok: true });
});

app.post('/auth/logout', (c) => {
  deleteCookie(c, PASSCODE_COOKIE_NAME, { path: '/' });
  return c.json({ ok: true });
});

// Dashboard snapshot (passcode-protected)
app.get('/dashboard', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const customerPhone = c.req.query('customerPhone') || undefined;
  const snapshot = await repo.getSnapshot(tenantId, customerPhone);
  return c.json(snapshot);
});

// Built-in Dual Phone Simulator endpoint
app.post('/simulate', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const schema = z.object({
    tenantId: z.string().default(RICE_MILL_TENANT_ID),
    fromPhone: z.string(),
    fromName: z.string().optional(),
    text: z.string().optional(),
    messageType: z.enum(['text', 'voice', 'location', 'interactive']).optional(),
    buttonId: z.string().optional(),
    voiceTranscript: z.string().optional(),
    voiceDurationSec: z.number().optional(),
    location: z
      .object({ lat: z.number(), lng: z.number(), label: z.string().optional() })
      .optional(),
  });
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    return c.json({ error: 'Invalid simulation payload', issues: parsed.error.issues }, 400);
  }
  const result = await processInboundMessage({
    ...parsed.data,
    sourceChannel: 'simulator',
  });
  const snapshot = await repo.getSnapshot(parsed.data.tenantId);
  return c.json({ ok: true, result, snapshot });
});

// Order lifecycle actions from dashboard
app.post('/orders/:id/approve', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const tenant = await repo.getTenant(tenantId);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const deliveryFee =
    typeof body.deliveryFee === 'number' && body.deliveryFee >= 0 ? body.deliveryFee : undefined;
  const discount =
    typeof body.discount === 'number' && body.discount >= 0 ? body.discount : undefined;
  const res = await approveOrderWorkflow({
    tenant,
    orderId: c.req.param('id'),
    deliveryFee,
    discount,
  });
  return c.json({ ok: true, order: res.order });
});

app.post('/orders/:id/reject', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const tenant = await repo.getTenant(tenantId);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
  const body = await c.req.json().catch(() => ({}));
  const res = await rejectOrderWorkflow({
    tenant,
    orderId: c.req.param('id'),
    reason: typeof body.reason === 'string' ? body.reason : undefined,
  });
  return c.json({ ok: true, order: res.order });
});

app.post('/orders/:id/dispatch', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const tenant = await repo.getTenant(tenantId);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
  const res = await dispatchOrderWorkflow({ tenant, orderId: c.req.param('id') });
  return c.json({ ok: true, order: res.order });
});

app.post('/orders/:id/paid', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const tenant = await repo.getTenant(tenantId);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
  const order = await markPaidWorkflow(tenant, c.req.param('id'));
  return c.json({ ok: true, order });
});

app.post('/orders/:id/deliver', async (c) => {
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orderId = c.req.param('id');
  const scope = getOrderAccessScope(c, orderId, tenantId, ['driver']);
  if (!scope) return c.json({ error: 'Unauthorized: driver token or dashboard login required' }, 401);
  const tenant = await repo.getTenant(tenantId);
  if (!tenant) return c.json({ error: 'Tenant not found' }, 404);
  const order = await markDeliveredWorkflow(tenant, orderId);
  return c.json({ ok: true, order });
});

// Live Uber-style Tracking snapshot (requires dashboard login or signed view/driver token)
app.get('/orders/:id/tracking', async (c) => {
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orderId = c.req.param('id');
  const scope = getOrderAccessScope(c, orderId, tenantId, ['view', 'driver']);
  if (!scope) return c.json({ error: 'Unauthorized: valid tracking token required' }, 401);
  const [tenant, order] = await Promise.all([
    repo.getTenant(tenantId),
    repo.getOrder(tenantId, orderId),
  ]);
  if (!tenant || !order) return c.json({ error: 'Order not found' }, 404);
  const rawGps = await repo.getDraft(tenantId, driverGpsSessionKey(order.id));
  const driverGps =
    typeof (rawGps as Record<string, unknown>).lat === 'number' &&
    typeof (rawGps as Record<string, unknown>).lng === 'number'
      ? (rawGps as unknown as DriverGpsPoint)
      : null;

  const destination =
    order.deliveryLat != null && order.deliveryLng != null
      ? { lat: order.deliveryLat, lng: order.deliveryLng, label: order.deliveryArea || 'Drop Pin' }
      : null;

  const activePoint = driverGps || DEFAULT_MILL_COORDS;
  const distanceKm = destination ? haversineKm(activePoint, destination) : null;
  const etaMinutes = distanceKm != null ? estimateTempoEtaMinutes(distanceKm) : null;

  return c.json({
    permissions: {
      canDrive: scope === 'admin' || scope === 'driver',
      role: scope,
    },
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      paymentStatus: order.paymentStatus,
      paymentMethod: order.paymentMethod,
      totalAmount: order.totalAmount,
      deliveryArea: order.deliveryArea,
      deliveryAddress: order.deliveryAddress,
      customerName: order.customerName,
      items: order.items.map((i) => ({
        name: i.productName,
        unitLabel: i.unitLabel,
        qty: i.qty,
      })),
      updatedAt: order.updatedAt,
    },
    tenant: {
      id: tenant.id,
      name: tenant.name,
      city: tenant.city,
      driverName: tenant.driverName,
      ownerPhone: tenant.ownerPhone,
    },
    mill: DEFAULT_MILL_COORDS,
    destination,
    driverGps,
    distanceKm,
    etaMinutes,
  });
});

// Driver live GPS ping (requires dashboard login or signed driver token)
app.post('/orders/:id/location', async (c) => {
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orderId = c.req.param('id');
  const scope = getOrderAccessScope(c, orderId, tenantId, ['driver']);
  if (!scope) return c.json({ error: 'Unauthorized: driver token or dashboard login required' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      lat: z.number().min(-90).max(90),
      lng: z.number().min(-180).max(180),
      heading: z.number().nullable().optional(),
      driverName: z.string().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid GPS coordinates' }, 400);
  const order = await repo.getOrder(tenantId, orderId);
  if (!order) return c.json({ error: 'Order not found' }, 404);

  const point: DriverGpsPoint = {
    lat: parsed.data.lat,
    lng: parsed.data.lng,
    heading: parsed.data.heading ?? null,
    driverName: parsed.data.driverName,
    updatedAt: new Date().toISOString(),
  };
  await repo.setDraft(tenantId, driverGpsSessionKey(order.id), point as unknown as Record<string, unknown>);
  return c.json({ ok: true, driverGps: point });
});

// Public demo sample PDF used on the landing page showcase (read-only in-memory sample)
app.get('/demo/sample-invoice', async (c) => {
  const sampleSeed = buildSeedState();
  const tenant = sampleSeed.tenants[0];
  const order = sampleSeed.orders[2];
  const pdfBuffer = await generateInvoicePdfBuffer(order, tenant);
  return new Response(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${order.orderNumber}-sample-bill.pdf"`,
      'Cache-Control': 'public, max-age=300',
    },
  });
});

// Real scannable UPI QR PNG for instant in-chat WhatsApp payments (dashboard auth or signed token)
app.get('/orders/:id/qr.png', async (c) => {
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orderId = c.req.param('id');
  const scope = getOrderAccessScope(c, orderId, tenantId, ['view', 'driver']);
  if (!scope) return c.json({ error: 'Unauthorized: valid order token required' }, 401);
  const [tenant, order] = await Promise.all([
    repo.getTenant(tenantId),
    repo.getOrder(tenantId, orderId),
  ]);
  if (!tenant || !order) return c.json({ error: 'Order not found' }, 404);
  const upiLink = buildUpiLink({
    upiId: tenant.upiId,
    payeeName: tenant.upiName,
    amount: order.totalAmount,
    note: `Order ${order.orderNumber}`,
  });
  const qrBuffer = await QRCode.toBuffer(upiLink, {
    width: 380,
    margin: 6,
    color: { dark: '#0F172A', light: '#FFFFFF' },
  });
  return new Response(new Uint8Array(qrBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'image/png',
      'Cache-Control': 'no-store',
    },
  });
});

// Real PDF Bill + UPI QR download/preview (dashboard auth or signed token)
app.get('/orders/:id/invoice', async (c) => {
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orderId = c.req.param('id');
  const scope = getOrderAccessScope(c, orderId, tenantId, ['view', 'driver']);
  if (!scope) return c.json({ error: 'Unauthorized: valid order token required' }, 401);
  const [tenant, order] = await Promise.all([
    repo.getTenant(tenantId),
    repo.getOrder(tenantId, orderId),
  ]);
  if (!tenant || !order) return c.json({ error: 'Invoice not found' }, 404);
  const pdfBuffer = await generateInvoicePdfBuffer(order, tenant);
  return new Response(new Uint8Array(pdfBuffer), {
    status: 200,
    headers: {
      'Content-Type': 'application/pdf',
      'Content-Disposition': `inline; filename="${order.orderNumber}-bill.pdf"`,
      'Cache-Control': 'no-store',
    },
  });
});

// Update product rates / stock
app.patch('/products/:id', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      retailPrice: z.number().positive().optional(),
      wholesalePrice: z.number().positive().optional(),
      stockQty: z.number().int().min(0).optional(),
      isActive: z.boolean().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid product patch' }, 400);
  const updated = await repo.updateProduct(tenantId, c.req.param('id'), parsed.data);
  if (!updated) return c.json({ error: 'Product not found' }, 404);
  await repo.addEvent(
    tenantId,
    'catalog_updated',
    `Updated ${updated.name} (${updated.unitLabel}): ₹${updated.retailPrice} / ${updated.stockQty} bags`,
    { productId: updated.id }
  );
  return c.json({ ok: true, product: updated });
});

// Update tenant configuration (SaaS-ready config editor)
app.patch('/tenants/:id', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const body = await c.req.json().catch(() => ({}));
  const parsed = z
    .object({
      ownerName: z.string().min(1).optional(),
      ownerPhone: z.string().min(6).optional(),
      driverName: z.string().nullable().optional(),
      driverPhone: z.string().nullable().optional(),
      upiId: z.string().min(3).optional(),
      upiName: z.string().min(1).optional(),
      gstin: z.string().nullable().optional(),
      freeDeliveryMinBags: z.number().int().min(0).optional(),
      defaultDeliveryFee: z.number().int().min(0).optional(),
      lowStockLimit: z.number().int().min(1).optional(),
      sheetsWebhookUrl: z.string().nullable().optional(),
    })
    .safeParse(body);
  if (!parsed.success) return c.json({ error: 'Invalid tenant config' }, 400);
  const updated = await repo.updateTenant(c.req.param('id'), parsed.data);
  if (!updated) return c.json({ error: 'Tenant not found' }, 404);
  return c.json({ ok: true, tenant: updated });
});

// Export orders CSV (opens cleanly in Google Sheets / Excel)
app.get('/export/orders.csv', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  const tenantId = c.req.query('tenantId') || RICE_MILL_TENANT_ID;
  const orders = await repo.listOrders(tenantId);
  const csv = buildOrdersCsv(orders);
  return new Response(csv, {
    status: 200,
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="${tenantId}-orders.csv"`,
    },
  });
});

// Reset demo store
app.post('/demo/reset', async (c) => {
  if (!isAuthorized(c)) return c.json({ error: 'Unauthorized' }, 401);
  await repo.resetDemoData();
  const snapshot = await repo.getSnapshot(RICE_MILL_TENANT_ID);
  return c.json({ ok: true, snapshot });
});

// Official Meta WhatsApp Cloud API webhook verification
app.get('/webhooks/whatsapp', (c) => {
  const mode = c.req.query('hub.mode');
  const token = c.req.query('hub.verify_token');
  const challenge = c.req.query('hub.challenge');
  if (mode === 'subscribe' && token === appConfig.whatsappVerifyToken && challenge) {
    return c.text(challenge, 200);
  }
  return c.text('Forbidden', 403);
});

// Official Meta WhatsApp Cloud API inbound webhook
app.post('/webhooks/whatsapp', async (c) => {
  const rawBody = await c.req.text();
  const sig = verifyMetaWebhookSignature(rawBody, c.req.header('x-hub-signature-256'));
  if (!sig.ok) {
    console.warn('[KaryaFlow] Rejected webhook with invalid X-Hub-Signature-256');
    return c.json({ received: false, error: 'Invalid signature' }, 401);
  }
  let payload: Record<string, unknown> | null = null;
  try {
    payload = JSON.parse(rawBody) as Record<string, unknown>;
  } catch {
    return c.json({ received: false }, 400);
  }
  if (!payload) return c.json({ received: false }, 400);

  // Acknowledge Meta immediately (<200ms) and process asynchronously with after()
  after(async () => {
    try {
      const entries = Array.isArray(payload.entry) ? payload.entry : [];
      const allTenants = await repo.listTenants();
      for (const entry of entries) {
        const changes = Array.isArray(entry.changes) ? entry.changes : [];
        for (const change of changes) {
          const value = change.value;
          const incomingPhoneId = String(value?.metadata?.phone_number_id || '').trim();
          const matchedTenant = incomingPhoneId
            ? allTenants.find((t) => t.whatsappPhoneId && t.whatsappPhoneId === incomingPhoneId)
            : undefined;
          const resolvedTenantId = matchedTenant?.id || RICE_MILL_TENANT_ID;
          const messages = Array.isArray(value?.messages) ? value.messages : [];
          const contactName = value?.contacts?.[0]?.profile?.name as string | undefined;
          for (const msg of messages) {
            const fromPhone = `+${String(msg.from || '').replace(/^\+/, '')}`;
            if (typeof msg.id === 'string' && msg.id && isDuplicateMsgId(msg.id)) {
              console.log(`[KaryaFlow] Duplicate webhook skipped: ${msg.id.slice(0, 12)}`);
              continue;
            }
            console.log(`[KaryaFlow] Webhook inbound (${msg.type}) tenant=${resolvedTenantId} from ${fromPhone.slice(0, 5)}***`);
            if (typeof msg.id === 'string' && msg.id) {
              // Fire native WhatsApp blue ticks + "typing..." indicator immediately
              void sendWhatsAppTypingIndicator(msg.id);
            }
            if (msg.type === 'text') {
              const r = await processInboundMessage({
                tenantId: resolvedTenantId,
                fromPhone,
                fromName: contactName,
                text: msg.text?.body || '',
                messageType: 'text',
                sourceChannel: 'whatsapp',
              });
              console.log(`[KaryaFlow] Replied in ${r.latencyMs}ms via ${r.engine}`);
            } else if (msg.type === 'interactive') {
              const btn = msg.interactive?.button_reply;
              const listReply = msg.interactive?.list_reply;
              const chosen = btn || listReply;
              if (chosen) {
                const r = await processInboundMessage({
                  tenantId: resolvedTenantId,
                  fromPhone,
                  fromName: contactName,
                  text: chosen.title,
                  buttonId: chosen.id,
                  messageType: 'interactive',
                  sourceChannel: 'whatsapp',
                });
                console.log(`[KaryaFlow] Interactive replied in ${r.latencyMs}ms via ${r.engine}`);
              }
            } else if (msg.type === 'sticker' || msg.type === 'image') {
              await processInboundMessage({
                tenantId: resolvedTenantId,
                fromPhone,
                fromName: contactName,
                text: msg.image?.caption || (msg.type === 'sticker' ? '[sticker]' : '[image]'),
                messageType: 'text',
                sourceChannel: 'whatsapp',
              });
            } else if (msg.type === 'location') {
              await processInboundMessage({
                tenantId: resolvedTenantId,
                fromPhone,
                fromName: contactName,
                location: {
                  lat: Number(msg.location?.latitude),
                  lng: Number(msg.location?.longitude),
                  label: msg.location?.name || msg.location?.address || undefined,
                },
                messageType: 'location',
                sourceChannel: 'whatsapp',
              });
            } else if (msg.type === 'audio' && msg.audio?.id) {
              const media = await downloadWhatsAppMedia(msg.audio.id);
              await processInboundMessage({
                tenantId: resolvedTenantId,
                fromPhone,
                fromName: contactName,
                audioBase64: media?.base64,
                audioMimeType: media?.mimeType,
                text: media ? 'Voice note received' : 'Voice note (media unavailable)',
                messageType: 'voice',
                sourceChannel: 'whatsapp',
              });
            }
          }
        }
      }
    } catch (err) {
      console.error('[KaryaFlow] Meta webhook async error:', err);
    }
  });

  return c.json({ ok: true });
});

export const GET = handle(app);
export const POST = handle(app);
export const PATCH = handle(app);
export const DELETE = handle(app);
