import fs from 'node:fs';
import path from 'node:path';
import { eq, and, desc } from 'drizzle-orm';
import { getPostgresDb } from './client';
import { supabaseRepo } from './supabase-adapter';
import * as schema from './schema';
import {
  buildSeedState,
  DEMO_CUSTOMER_PHONE,
  DEMO_OWNER_PHONE,
  DEMO_DRIVER_PHONE,
  RICE_MILL_TENANT_ID,
  type LocalDbState,
} from './seed-data';
import { appConfig, getSystemHealth } from '@/lib/config';
import { uid } from '@/lib/utils';
import type {
  ActivityEvent,
  ChatMessage,
  ConversationDraft,
  Customer,
  CustomerType,
  DashboardSnapshot,
  JobLog,
  MessageMeta,
  MessageRole,
  MessageType,
  Order,
  OrderItem,
  OrderStatus,
  PaymentMethod,
  PaymentStatus,
  Product,
  Tenant,
} from '@/lib/types';

const STORE_FILE = path.resolve(process.cwd(), 'data', 'local-store.json');

declare global {
  // eslint-disable-next-line no-var
  var __karyaflowLocalState: LocalDbState | undefined;
}

function ensureLocalState(): LocalDbState {
  if (globalThis.__karyaflowLocalState) {
    return globalThis.__karyaflowLocalState;
  }
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw) as LocalDbState;
      if (parsed && Array.isArray(parsed.tenants) && parsed.tenants.length > 0) {
        globalThis.__karyaflowLocalState = parsed;
        return parsed;
      }
    }
  } catch {
    // Fallback to fresh seed if file is corrupt or unreadable (e.g. read-only FS)
  }
  const seeded = buildSeedState();
  globalThis.__karyaflowLocalState = seeded;
  persistLocalState(seeded);
  return seeded;
}

function persistLocalState(state: LocalDbState): void {
  try {
    fs.mkdirSync(path.dirname(STORE_FILE), { recursive: true });
    fs.writeFileSync(STORE_FILE, JSON.stringify(state, null, 2), 'utf8');
  } catch {
    // In serverless read-only environments (without DATABASE_URL), keep in memory.
  }
}

function mapPgTenant(row: typeof schema.tenants.$inferSelect): Tenant {
  return {
    id: row.id,
    name: row.name,
    businessType: row.businessType,
    city: row.city,
    ownerName: row.ownerName,
    ownerPhone: row.ownerPhone,
    driverName: row.driverName,
    driverPhone: row.driverPhone,
    whatsappPhoneId: row.whatsappPhoneId,
    upiId: row.upiId,
    upiName: row.upiName,
    gstin: row.gstin,
    currency: row.currency,
    languages: row.languages,
    greeting: row.greeting,
    systemPrompt: row.systemPrompt,
    enabledTools: row.enabledTools,
    lowStockLimit: row.lowStockLimit,
    freeDeliveryMinBags: row.freeDeliveryMinBags,
    defaultDeliveryFee: row.defaultDeliveryFee,
    invoiceFooter: row.invoiceFooter,
    sheetsWebhookUrl: row.sheetsWebhookUrl,
    isActive: row.isActive,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapPgProduct(row: typeof schema.products.$inferSelect): Product {
  return {
    id: row.id,
    tenantId: row.tenantId,
    sku: row.sku,
    name: row.name,
    category: row.category,
    unitLabel: row.unitLabel,
    retailPrice: Number(row.retailPrice),
    wholesalePrice: Number(row.wholesalePrice),
    wholesaleMinQty: row.wholesaleMinQty,
    stockQty: row.stockQty,
    isActive: row.isActive,
    aliases: row.aliases,
    updatedAt: row.updatedAt.toISOString(),
  };
}

function mapPgCustomer(row: typeof schema.customers.$inferSelect): Customer {
  return {
    id: row.id,
    tenantId: row.tenantId,
    phone: row.phone,
    name: row.name,
    customerType: (row.customerType as CustomerType) || 'retail',
    area: row.area,
    address: row.address,
    lat: row.lat,
    lng: row.lng,
    notes: row.notes,
    createdAt: row.createdAt.toISOString(),
  };
}

async function ensurePgSeeded() {
  const db = getPostgresDb();
  if (!db) return;
  const existing = await db.select({ id: schema.tenants.id }).from(schema.tenants).limit(1);
  if (existing.length > 0) return;

  const seed = buildSeedState();
  for (const t of seed.tenants) {
    await db
      .insert(schema.tenants)
      .values({
        id: t.id,
        name: t.name,
        businessType: t.businessType,
        city: t.city,
        ownerName: t.ownerName,
        ownerPhone: t.ownerPhone,
        driverName: t.driverName,
        driverPhone: t.driverPhone,
        whatsappPhoneId: t.whatsappPhoneId,
        upiId: t.upiId,
        upiName: t.upiName,
        gstin: t.gstin,
        currency: t.currency,
        languages: t.languages,
        greeting: t.greeting,
        systemPrompt: t.systemPrompt,
        enabledTools: t.enabledTools,
        lowStockLimit: t.lowStockLimit,
        freeDeliveryMinBags: t.freeDeliveryMinBags,
        defaultDeliveryFee: t.defaultDeliveryFee,
        invoiceFooter: t.invoiceFooter,
        sheetsWebhookUrl: t.sheetsWebhookUrl,
        isActive: t.isActive,
      })
      .onConflictDoNothing();
  }
  for (const p of seed.products) {
    await db
      .insert(schema.products)
      .values({
        id: p.id,
        tenantId: p.tenantId,
        sku: p.sku,
        name: p.name,
        category: p.category,
        unitLabel: p.unitLabel,
        retailPrice: String(p.retailPrice),
        wholesalePrice: String(p.wholesalePrice),
        wholesaleMinQty: p.wholesaleMinQty,
        stockQty: p.stockQty,
        isActive: p.isActive,
        aliases: p.aliases,
      })
      .onConflictDoNothing();
  }
  for (const c of seed.customers) {
    await db
      .insert(schema.customers)
      .values({
        id: c.id,
        tenantId: c.tenantId,
        phone: c.phone,
        name: c.name,
        customerType: c.customerType,
        area: c.area,
        address: c.address,
        lat: c.lat,
        lng: c.lng,
        notes: c.notes,
      })
      .onConflictDoNothing();
  }
  for (const o of seed.orders) {
    await db
      .insert(schema.orders)
      .values({
        id: o.id,
        tenantId: o.tenantId,
        orderNumber: o.orderNumber,
        customerId: o.customerId,
        status: o.status,
        paymentStatus: o.paymentStatus,
        paymentMethod: o.paymentMethod,
        subtotal: String(o.subtotal),
        deliveryFee: String(o.deliveryFee),
        discount: String(o.discount),
        totalAmount: String(o.totalAmount),
        deliveryArea: o.deliveryArea,
        deliveryAddress: o.deliveryAddress,
        deliveryLat: o.deliveryLat,
        deliveryLng: o.deliveryLng,
        notes: o.notes,
        sourceChannel: o.sourceChannel,
      })
      .onConflictDoNothing();
    for (const item of o.items) {
      await db
        .insert(schema.orderItems)
        .values({
          id: item.id,
          tenantId: item.tenantId,
          orderId: item.orderId,
          productId: item.productId,
          productName: item.productName,
          unitLabel: item.unitLabel,
          qty: item.qty,
          unitPrice: String(item.unitPrice),
          pricingTier: item.pricingTier,
          lineTotal: String(item.lineTotal),
        })
        .onConflictDoNothing();
    }
  }
  for (const m of seed.messages) {
    await db
      .insert(schema.messages)
      .values({
        id: m.id,
        tenantId: m.tenantId,
        phone: m.phone,
        role: m.role,
        direction: m.direction,
        content: m.content,
        messageType: m.messageType,
        metaJson: m.meta as Record<string, unknown> | null,
      })
      .onConflictDoNothing();
  }
  for (const e of seed.events) {
    await db
      .insert(schema.activityEvents)
      .values({
        id: e.id,
        tenantId: e.tenantId,
        eventType: e.eventType,
        summary: e.summary,
        payloadJson: e.payload,
      })
      .onConflictDoNothing();
  }
}

export const repo = {
  async listTenants(): Promise<Tenant[]> {
    const sb = await supabaseRepo.listTenants();
    if (sb && sb.length > 0) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db.select().from(schema.tenants);
      return rows.map(mapPgTenant);
    }
    return [...ensureLocalState().tenants];
  },

  async getTenant(tenantId = appConfig.defaultTenantId): Promise<Tenant | null> {
    const sb = await supabaseRepo.getTenant(tenantId);
    if (sb !== undefined) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db
        .select()
        .from(schema.tenants)
        .where(eq(schema.tenants.id, tenantId))
        .limit(1);
      return rows[0] ? mapPgTenant(rows[0]) : null;
    }
    return ensureLocalState().tenants.find((t) => t.id === tenantId) || null;
  },

  async updateTenant(
    tenantId: string,
    patch: Partial<
      Pick<
        Tenant,
        | 'name'
        | 'ownerName'
        | 'ownerPhone'
        | 'driverName'
        | 'driverPhone'
        | 'upiId'
        | 'upiName'
        | 'gstin'
        | 'greeting'
        | 'freeDeliveryMinBags'
        | 'defaultDeliveryFee'
        | 'lowStockLimit'
        | 'invoiceFooter'
        | 'sheetsWebhookUrl'
      >
    >
  ): Promise<Tenant | null> {
    const sb = await supabaseRepo.updateTenant(tenantId, patch);
    if (sb !== undefined) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const [updated] = await db
        .update(schema.tenants)
        .set({ ...patch, updatedAt: new Date() })
        .where(eq(schema.tenants.id, tenantId))
        .returning();
      return updated ? mapPgTenant(updated) : null;
    }
    const state = ensureLocalState();
    const t = state.tenants.find((x) => x.id === tenantId);
    if (!t) return null;
    Object.assign(t, patch, { updatedAt: new Date().toISOString() });
    persistLocalState(state);
    return t;
  },

  async listProducts(tenantId: string): Promise<Product[]> {
    const sb = await supabaseRepo.listProducts(tenantId);
    if (sb) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db
        .select()
        .from(schema.products)
        .where(eq(schema.products.tenantId, tenantId));
      return rows.map(mapPgProduct);
    }
    return ensureLocalState().products.filter((p) => p.tenantId === tenantId);
  },

  async updateProduct(
    tenantId: string,
    productId: string,
    patch: Partial<Pick<Product, 'retailPrice' | 'wholesalePrice' | 'stockQty' | 'isActive'>>
  ): Promise<Product | null> {
    const sb = await supabaseRepo.updateProduct(tenantId, productId, patch);
    if (sb !== undefined) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const updateVals: Record<string, unknown> = { updatedAt: new Date() };
      if (patch.retailPrice !== undefined) updateVals.retailPrice = String(patch.retailPrice);
      if (patch.wholesalePrice !== undefined)
        updateVals.wholesalePrice = String(patch.wholesalePrice);
      if (patch.stockQty !== undefined) updateVals.stockQty = patch.stockQty;
      if (patch.isActive !== undefined) updateVals.isActive = patch.isActive;
      const [row] = await db
        .update(schema.products)
        .set(updateVals)
        .where(and(eq(schema.products.tenantId, tenantId), eq(schema.products.id, productId)))
        .returning();
      return row ? mapPgProduct(row) : null;
    }
    const state = ensureLocalState();
    const p = state.products.find((x) => x.tenantId === tenantId && x.id === productId);
    if (!p) return null;
    Object.assign(p, patch, { updatedAt: new Date().toISOString() });
    persistLocalState(state);
    return p;
  },

  async findOrCreateCustomer(
    tenantId: string,
    input: { phone: string; name?: string; area?: string; address?: string; lat?: number; lng?: number }
  ): Promise<Customer> {
    const sb = await supabaseRepo.findOrCreateCustomer(tenantId, input);
    if (sb) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db
        .select()
        .from(schema.customers)
        .where(and(eq(schema.customers.tenantId, tenantId), eq(schema.customers.phone, input.phone)))
        .limit(1);
      if (rows[0]) {
        const current = mapPgCustomer(rows[0]);
        if (input.area || input.lat !== undefined || input.address) {
          const [upd] = await db
            .update(schema.customers)
            .set({
              area: input.area ?? current.area,
              address: input.address ?? current.address,
              lat: input.lat ?? current.lat,
              lng: input.lng ?? current.lng,
            })
            .where(eq(schema.customers.id, current.id))
            .returning();
          return mapPgCustomer(upd);
        }
        return current;
      }
      const id = uid('cust');
      const [inserted] = await db
        .insert(schema.customers)
        .values({
          id,
          tenantId,
          phone: input.phone,
          name: input.name || `Customer ${input.phone.slice(-4)}`,
          customerType: 'retail',
          area: input.area || null,
          address: input.address || null,
          lat: input.lat ?? null,
          lng: input.lng ?? null,
          notes: null,
        })
        .returning();
      return mapPgCustomer(inserted);
    }

    const state = ensureLocalState();
    let c = state.customers.find((x) => x.tenantId === tenantId && x.phone === input.phone);
    if (!c) {
      c = {
        id: uid('cust'),
        tenantId,
        phone: input.phone,
        name: input.name || `Customer ${input.phone.slice(-4)}`,
        customerType: 'retail',
        area: input.area || null,
        address: input.address || null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
        notes: null,
        createdAt: new Date().toISOString(),
      };
      state.customers.unshift(c);
    } else {
      if (input.area) c.area = input.area;
      if (input.address) c.address = input.address;
      if (input.lat !== undefined) c.lat = input.lat;
      if (input.lng !== undefined) c.lng = input.lng;
    }
    persistLocalState(state);
    return c;
  },

  async listCustomers(tenantId: string): Promise<Customer[]> {
    const sb = await supabaseRepo.listCustomers(tenantId);
    if (sb) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db
        .select()
        .from(schema.customers)
        .where(eq(schema.customers.tenantId, tenantId))
        .orderBy(desc(schema.customers.createdAt));
      return rows.map(mapPgCustomer);
    }
    return ensureLocalState().customers.filter((c) => c.tenantId === tenantId);
  },

  async listOrders(tenantId: string): Promise<Order[]> {
    const sb = await supabaseRepo.listOrders(tenantId);
    if (sb) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const [orderRows, itemRows, customerRows] = await Promise.all([
        db
          .select()
          .from(schema.orders)
          .where(eq(schema.orders.tenantId, tenantId))
          .orderBy(desc(schema.orders.createdAt)),
        db.select().from(schema.orderItems).where(eq(schema.orderItems.tenantId, tenantId)),
        db.select().from(schema.customers).where(eq(schema.customers.tenantId, tenantId)),
      ]);
      const custMap = new Map(customerRows.map((c) => [c.id, c]));
      const itemsByOrder = new Map<string, OrderItem[]>();
      for (const row of itemRows) {
        const list = itemsByOrder.get(row.orderId) || [];
        list.push({
          id: row.id,
          tenantId: row.tenantId,
          orderId: row.orderId,
          productId: row.productId,
          productName: row.productName,
          unitLabel: row.unitLabel,
          qty: row.qty,
          unitPrice: Number(row.unitPrice),
          pricingTier: row.pricingTier as CustomerType,
          lineTotal: Number(row.lineTotal),
        });
        itemsByOrder.set(row.orderId, list);
      }
      return orderRows.map((o) => {
        const cust = custMap.get(o.customerId);
        return {
          id: o.id,
          tenantId: o.tenantId,
          orderNumber: o.orderNumber,
          customerId: o.customerId,
          customerName: cust?.name || 'Customer',
          customerPhone: cust?.phone || '',
          status: o.status as OrderStatus,
          paymentStatus: o.paymentStatus as PaymentStatus,
          paymentMethod: o.paymentMethod as PaymentMethod,
          subtotal: Number(o.subtotal),
          deliveryFee: Number(o.deliveryFee),
          discount: Number(o.discount),
          totalAmount: Number(o.totalAmount),
          deliveryArea: o.deliveryArea,
          deliveryAddress: o.deliveryAddress,
          deliveryLat: o.deliveryLat,
          deliveryLng: o.deliveryLng,
          notes: o.notes,
          sourceChannel: o.sourceChannel as Order['sourceChannel'],
          items: itemsByOrder.get(o.id) || [],
          createdAt: o.createdAt.toISOString(),
          updatedAt: o.updatedAt.toISOString(),
        };
      });
    }
    return ensureLocalState()
      .orders.filter((o) => o.tenantId === tenantId)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  },

  async getOrder(tenantId: string, orderIdOrNumber: string): Promise<Order | null> {
    const orders = await repo.listOrders(tenantId);
    const needle = orderIdOrNumber.trim().toLowerCase();
    return (
      orders.find((o) => o.id === orderIdOrNumber || o.orderNumber.toLowerCase() === needle) || null
    );
  },

  async createOrder(
    tenantId: string,
    input: {
      customer: Customer;
      items: Array<{
        productId: string;
        productName: string;
        unitLabel: string;
        qty: number;
        unitPrice: number;
        pricingTier: CustomerType;
      }>;
      deliveryFee: number;
      paymentMethod: PaymentMethod;
      deliveryArea?: string | null;
      deliveryAddress?: string | null;
      deliveryLat?: number | null;
      deliveryLng?: number | null;
      notes?: string | null;
      sourceChannel: 'whatsapp' | 'simulator' | 'dashboard';
    }
  ): Promise<Order> {
    const existingOrders = await repo.listOrders(tenantId);
    const maxNum = existingOrders.reduce((max, o) => {
      const m = o.orderNumber.match(/(\d+)$/);
      return m ? Math.max(max, Number(m[1])) : max;
    }, 100);
    const orderNumber = `SLM-${maxNum + 1}`;
    const id = uid('ord');
    const subtotal = input.items.reduce((sum, i) => sum + i.qty * i.unitPrice, 0);
    const totalAmount = subtotal + input.deliveryFee;
    const nowIso = new Date().toISOString();

    const orderItems: OrderItem[] = input.items.map((i) => ({
      id: uid('oi'),
      tenantId,
      orderId: id,
      productId: i.productId,
      productName: i.productName,
      unitLabel: i.unitLabel,
      qty: i.qty,
      unitPrice: i.unitPrice,
      pricingTier: i.pricingTier,
      lineTotal: i.qty * i.unitPrice,
    }));

    const order: Order = {
      id,
      tenantId,
      orderNumber,
      customerId: input.customer.id,
      customerName: input.customer.name,
      customerPhone: input.customer.phone,
      status: 'awaiting_approval',
      paymentStatus: 'unpaid',
      paymentMethod: input.paymentMethod,
      subtotal,
      deliveryFee: input.deliveryFee,
      discount: 0,
      totalAmount,
      deliveryArea: input.deliveryArea ?? input.customer.area,
      deliveryAddress: input.deliveryAddress ?? input.customer.address,
      deliveryLat: input.deliveryLat ?? input.customer.lat,
      deliveryLng: input.deliveryLng ?? input.customer.lng,
      notes: input.notes ?? null,
      sourceChannel: input.sourceChannel,
      items: orderItems,
      createdAt: nowIso,
      updatedAt: nowIso,
    };

    const sb = await supabaseRepo.createOrder(order);
    if (sb) return sb;

    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      await db.insert(schema.orders).values({
        id: order.id,
        tenantId,
        orderNumber: order.orderNumber,
        customerId: order.customerId,
        status: order.status,
        paymentStatus: order.paymentStatus,
        paymentMethod: order.paymentMethod,
        subtotal: String(order.subtotal),
        deliveryFee: String(order.deliveryFee),
        discount: '0',
        totalAmount: String(order.totalAmount),
        deliveryArea: order.deliveryArea,
        deliveryAddress: order.deliveryAddress,
        deliveryLat: order.deliveryLat,
        deliveryLng: order.deliveryLng,
        notes: order.notes,
        sourceChannel: order.sourceChannel,
      });
      for (const item of orderItems) {
        await db.insert(schema.orderItems).values({
          id: item.id,
          tenantId,
          orderId: id,
          productId: item.productId,
          productName: item.productName,
          unitLabel: item.unitLabel,
          qty: item.qty,
          unitPrice: String(item.unitPrice),
          pricingTier: item.pricingTier,
          lineTotal: String(item.lineTotal),
        });
      }
      return order;
    }

    const state = ensureLocalState();
    state.orders.unshift(order);
    state.orderSeq[tenantId] = maxNum + 1;
    persistLocalState(state);
    return order;
  },

  async updateOrder(
    tenantId: string,
    orderId: string,
    patch: Partial<
      Pick<Order, 'status' | 'paymentStatus' | 'deliveryFee' | 'discount' | 'totalAmount' | 'notes'>
    >
  ): Promise<Order | null> {
    const current = await repo.getOrder(tenantId, orderId);
    if (!current) return null;

    const deliveryFee = patch.deliveryFee ?? current.deliveryFee;
    const discount = patch.discount ?? current.discount;
    const totalAmount = patch.totalAmount ?? Math.max(0, current.subtotal + deliveryFee - discount);

    const sbOk = await supabaseRepo.updateOrder(tenantId, current.id, {
      status: patch.status,
      paymentStatus: patch.paymentStatus,
      deliveryFee,
      discount,
      totalAmount,
      notes: patch.notes,
    });
    if (sbOk) return repo.getOrder(tenantId, current.id);

    const db = getPostgresDb();
    if (db) {
      await db
        .update(schema.orders)
        .set({
          status: patch.status ?? current.status,
          paymentStatus: patch.paymentStatus ?? current.paymentStatus,
          deliveryFee: String(deliveryFee),
          discount: String(discount),
          totalAmount: String(totalAmount),
          notes: patch.notes ?? current.notes,
          updatedAt: new Date(),
        })
        .where(and(eq(schema.orders.tenantId, tenantId), eq(schema.orders.id, current.id)));
      return repo.getOrder(tenantId, current.id);
    }

    const state = ensureLocalState();
    const o = state.orders.find((x) => x.tenantId === tenantId && x.id === current.id);
    if (!o) return null;
    Object.assign(o, patch, {
      deliveryFee,
      discount,
      totalAmount,
      updatedAt: new Date().toISOString(),
    });
    persistLocalState(state);
    return o;
  },

  async decrementStock(tenantId: string, items: OrderItem[]): Promise<Product[]> {
    const lowStockProducts: Product[] = [];
    const tenant = await repo.getTenant(tenantId);
    const limit = tenant?.lowStockLimit ?? 15;
    const allProducts = await repo.listProducts(tenantId);

    for (const item of items) {
      const p = allProducts.find((x) => x.id === item.productId);
      if (!p) continue;
      const nextStock = Math.max(0, p.stockQty - item.qty);
      const updated = await repo.updateProduct(tenantId, p.id, { stockQty: nextStock });
      if (updated && updated.stockQty <= limit) {
        lowStockProducts.push(updated);
      }
    }
    return lowStockProducts;
  },

  async addMessage(
    tenantId: string,
    input: {
      phone: string;
      role: MessageRole;
      direction: 'inbound' | 'outbound';
      content: string;
      messageType?: MessageType;
      meta?: MessageMeta | null;
    }
  ): Promise<ChatMessage> {
    const msg: ChatMessage = {
      id: uid('msg'),
      tenantId,
      phone: input.phone,
      role: input.role,
      direction: input.direction,
      content: input.content,
      messageType: input.messageType || 'text',
      meta: input.meta ?? null,
      createdAt: new Date().toISOString(),
    };
    const sbOk = await supabaseRepo.addMessage(msg);
    if (sbOk) return msg;
    const db = getPostgresDb();
    if (db) {
      await db.insert(schema.messages).values({
        id: msg.id,
        tenantId,
        phone: msg.phone,
        role: msg.role,
        direction: msg.direction,
        content: msg.content,
        messageType: msg.messageType,
        metaJson: msg.meta as Record<string, unknown> | null,
      });
      return msg;
    }
    const state = ensureLocalState();
    state.messages.push(msg);
    if (state.messages.length > 400) {
      state.messages = state.messages.slice(-400);
    }
    persistLocalState(state);
    return msg;
  },

  async listMessages(tenantId: string, phone: string): Promise<ChatMessage[]> {
    const sb = await supabaseRepo.listMessages(tenantId, phone);
    if (sb) return sb;
    const db = getPostgresDb();
    if (db) {
      await ensurePgSeeded();
      const rows = await db
        .select()
        .from(schema.messages)
        .where(and(eq(schema.messages.tenantId, tenantId), eq(schema.messages.phone, phone)));
      return rows
        .map((r) => ({
          id: r.id,
          tenantId: r.tenantId,
          phone: r.phone,
          role: r.role as MessageRole,
          direction: r.direction as 'inbound' | 'outbound',
          content: r.content,
          messageType: r.messageType as MessageType,
          meta: (r.metaJson as MessageMeta | null) ?? null,
          createdAt: r.createdAt.toISOString(),
        }))
        .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
    }
    return ensureLocalState()
      .messages.filter((m) => m.tenantId === tenantId && m.phone === phone)
      .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  },

  async getDraft(tenantId: string, phone: string): Promise<ConversationDraft> {
    const sb = await supabaseRepo.getDraft(tenantId, phone);
    if (sb !== null) return sb;
    const db = getPostgresDb();
    if (db) {
      const rows = await db
        .select()
        .from(schema.conversationSessions)
        .where(
          and(
            eq(schema.conversationSessions.tenantId, tenantId),
            eq(schema.conversationSessions.phone, phone)
          )
        )
        .limit(1);
      return (rows[0]?.draftJson as ConversationDraft) || {};
    }
    const key = `${tenantId}:${phone}`;
    return (ensureLocalState().sessions[key] as ConversationDraft) || {};
  },

  async setDraft(tenantId: string, phone: string, draft: ConversationDraft): Promise<void> {
    const sbOk = await supabaseRepo.setDraft(tenantId, phone, draft);
    if (sbOk) return;
    const db = getPostgresDb();
    if (db) {
      await db
        .insert(schema.conversationSessions)
        .values({
          tenantId,
          phone,
          draftJson: draft as Record<string, unknown>,
          updatedAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [schema.conversationSessions.tenantId, schema.conversationSessions.phone],
          set: { draftJson: draft as Record<string, unknown>, updatedAt: new Date() },
        });
      return;
    }
    const state = ensureLocalState();
    state.sessions[`${tenantId}:${phone}`] = draft as Record<string, unknown>;
    persistLocalState(state);
  },

  async addEvent(
    tenantId: string,
    eventType: string,
    summary: string,
    payload: Record<string, unknown> | null = null
  ): Promise<ActivityEvent> {
    const evt: ActivityEvent = {
      id: uid('evt'),
      tenantId,
      eventType,
      summary,
      payload,
      createdAt: new Date().toISOString(),
    };
    const sbOk = await supabaseRepo.addEvent(evt);
    if (sbOk) return evt;
    const db = getPostgresDb();
    if (db) {
      await db.insert(schema.activityEvents).values({
        id: evt.id,
        tenantId,
        eventType,
        summary,
        payloadJson: payload,
      });
      return evt;
    }
    const state = ensureLocalState();
    state.events.unshift(evt);
    if (state.events.length > 100) state.events = state.events.slice(0, 100);
    persistLocalState(state);
    return evt;
  },

  async addJobLog(
    tenantId: string,
    jobType: string,
    status: JobLog['status'],
    detail: string,
    durationMs: number
  ): Promise<JobLog> {
    const log: JobLog = {
      id: uid('job'),
      tenantId,
      jobType,
      status,
      detail,
      durationMs,
      createdAt: new Date().toISOString(),
    };
    const sbOk = await supabaseRepo.addJobLog(log);
    if (sbOk) return log;
    const db = getPostgresDb();
    if (db) {
      await db.insert(schema.jobLogs).values({
        id: log.id,
        tenantId,
        jobType,
        status,
        detail,
        durationMs,
      });
      return log;
    }
    const state = ensureLocalState();
    state.jobs.unshift(log);
    if (state.jobs.length > 60) state.jobs = state.jobs.slice(0, 60);
    persistLocalState(state);
    return log;
  },

  async getSnapshot(
    tenantId = RICE_MILL_TENANT_ID,
    customerPhone?: string
  ): Promise<DashboardSnapshot> {
    const [tenants, tenant, products, orders, customers] = await Promise.all([
      repo.listTenants(),
      repo.getTenant(tenantId),
      repo.listProducts(tenantId),
      repo.listOrders(tenantId),
      repo.listCustomers(tenantId),
    ]);

    const activeTenant = tenant || tenants[0];
    const resolvedCustomerPhone =
      customerPhone ||
      orders.find((o) => o.sourceChannel === 'whatsapp')?.customerPhone ||
      customers[0]?.phone ||
      DEMO_CUSTOMER_PHONE;
    const [customerMessages, ownerMessages, driverMessages] = await Promise.all([
      repo.listMessages(activeTenant.id, resolvedCustomerPhone),
      repo.listMessages(activeTenant.id, activeTenant.ownerPhone || DEMO_OWNER_PHONE),
      repo.listMessages(activeTenant.id, activeTenant.driverPhone || DEMO_DRIVER_PHONE),
    ]);

    let events: ActivityEvent[] = [];
    let jobs: JobLog[] = [];
    const sbEvents = await supabaseRepo.listEvents(activeTenant.id, 25);
    const sbJobs = await supabaseRepo.listJobLogs(activeTenant.id, 15);
    if (sbEvents && sbJobs) {
      events = sbEvents;
      jobs = sbJobs;
    } else if (getPostgresDb()) {
      const db = getPostgresDb()!;
      const [evRows, jobRows] = await Promise.all([
        db
          .select()
          .from(schema.activityEvents)
          .where(eq(schema.activityEvents.tenantId, activeTenant.id))
          .orderBy(desc(schema.activityEvents.createdAt))
          .limit(25),
        db
          .select()
          .from(schema.jobLogs)
          .where(eq(schema.jobLogs.tenantId, activeTenant.id))
          .orderBy(desc(schema.jobLogs.createdAt))
          .limit(15),
      ]);
      events = evRows.map((e) => ({
        id: e.id,
        tenantId: e.tenantId,
        eventType: e.eventType,
        summary: e.summary,
        payload: e.payloadJson,
        createdAt: e.createdAt.toISOString(),
      }));
      jobs = jobRows.map((j) => ({
        id: j.id,
        tenantId: j.tenantId,
        jobType: j.jobType,
        status: j.status as JobLog['status'],
        detail: j.detail,
        durationMs: j.durationMs,
        createdAt: j.createdAt.toISOString(),
      }));
    } else {
      const st = ensureLocalState();
      events = st.events.filter((e) => e.tenantId === activeTenant.id).slice(0, 25);
      jobs = st.jobs.filter((j) => j.tenantId === activeTenant.id).slice(0, 15);
    }

    const activeOrders = orders.filter((o) => o.status !== 'rejected');
    const todayRevenue = activeOrders.reduce((s, o) => s + o.totalAmount, 0);
    const awaitingApproval = orders.filter((o) => o.status === 'awaiting_approval').length;
    const unpaidOrders = activeOrders.filter((o) => o.paymentStatus === 'unpaid');
    const pendingPaymentAmount = unpaidOrders.reduce((s, o) => s + o.totalAmount, 0);
    const lowStockCount = products.filter((p) => p.stockQty <= activeTenant.lowStockLimit).length;
    const totalBagsInStock = products.reduce((s, p) => s + p.stockQty, 0);

    return {
      tenant: activeTenant,
      tenants: tenants.map((t) => ({
        id: t.id,
        name: t.name,
        businessType: t.businessType,
        city: t.city,
        isActive: t.isActive,
      })),
      stats: {
        todayRevenue,
        todayOrders: activeOrders.length,
        awaitingApproval,
        pendingPaymentAmount,
        pendingPaymentCount: unpaidOrders.length,
        lowStockCount,
        totalBagsInStock,
      },
      products,
      orders,
      customers,
      messages: {
        customerPhone: resolvedCustomerPhone,
        customerMessages,
        ownerMessages,
        driverMessages,
      },
      events,
      jobs,
      health: getSystemHealth(),
    };
  },

  async resetDemoData(): Promise<void> {
    const fresh = buildSeedState();
    globalThis.__karyaflowLocalState = fresh;
    persistLocalState(fresh);
  },
};
