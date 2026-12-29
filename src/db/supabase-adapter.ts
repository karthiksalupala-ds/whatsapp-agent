import { getSupabaseAdmin } from './supabase-client';
import { uid } from '@/lib/utils';
import type {
  ActivityEvent,
  ChatMessage,
  ConversationDraft,
  Customer,
  CustomerType,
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

// Maps snake_case Supabase REST rows <-> camelCase app types.
// Runs over HTTPS using SUPABASE_SERVICE_ROLE_KEY so Vercel serverless functions
// persist 100% of chat history, carts, orders, stock & events permanently.

function mapTenant(r: Record<string, unknown>): Tenant {
  return {
    id: String(r.id),
    name: String(r.name),
    businessType: String(r.business_type),
    city: String(r.city || 'Hyderabad'),
    ownerName: String(r.owner_name),
    ownerPhone: String(r.owner_phone),
    driverName: (r.driver_name as string | null) ?? null,
    driverPhone: (r.driver_phone as string | null) ?? null,
    whatsappPhoneId: (r.whatsapp_phone_id as string | null) ?? null,
    upiId: String(r.upi_id),
    upiName: String(r.upi_name),
    gstin: (r.gstin as string | null) ?? null,
    currency: String(r.currency || 'INR'),
    languages: (r.languages as string[]) || ['en', 'te', 'hi'],
    greeting: String(r.greeting || ''),
    systemPrompt: String(r.system_prompt || ''),
    enabledTools: (r.enabled_tools as string[]) || [],
    lowStockLimit: Number(r.low_stock_limit ?? 15),
    freeDeliveryMinBags: Number(r.free_delivery_min_bags ?? 5),
    defaultDeliveryFee: Number(r.default_delivery_fee ?? 80),
    invoiceFooter: String(r.invoice_footer || ''),
    sheetsWebhookUrl: (r.sheets_webhook_url as string | null) ?? null,
    isActive: Boolean(r.is_active),
    createdAt: String(r.created_at),
    updatedAt: String(r.updated_at),
  };
}

function mapProduct(r: Record<string, unknown>): Product {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    sku: String(r.sku),
    name: String(r.name),
    category: String(r.category),
    unitLabel: String(r.unit_label),
    retailPrice: Number(r.retail_price),
    wholesalePrice: Number(r.wholesale_price),
    wholesaleMinQty: Number(r.wholesale_min_qty ?? 5),
    stockQty: Number(r.stock_qty ?? 0),
    isActive: Boolean(r.is_active),
    aliases: (r.aliases as string[]) || [],
    updatedAt: String(r.updated_at),
  };
}

function mapCustomer(r: Record<string, unknown>): Customer {
  return {
    id: String(r.id),
    tenantId: String(r.tenant_id),
    phone: String(r.phone),
    name: String(r.name),
    customerType: ((r.customer_type as string) || 'retail') as CustomerType,
    area: (r.area as string | null) ?? null,
    address: (r.address as string | null) ?? null,
    lat: r.lat == null ? null : Number(r.lat),
    lng: r.lng == null ? null : Number(r.lng),
    notes: (r.notes as string | null) ?? null,
    createdAt: String(r.created_at),
  };
}

export const supabaseRepo = {
  async listTenants(): Promise<Tenant[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb.from('tenants').select('*');
    if (error) {
      console.error('[Supabase REST] listTenants:', error.message);
      return null;
    }
    return (data || []).map((r) => mapTenant(r as Record<string, unknown>));
  },

  async getTenant(tenantId: string): Promise<Tenant | null | undefined> {
    const sb = getSupabaseAdmin();
    if (!sb) return undefined;
    const { data, error } = await sb.from('tenants').select('*').eq('id', tenantId).maybeSingle();
    if (error) {
      console.error('[Supabase REST] getTenant:', error.message);
      return undefined;
    }
    return data ? mapTenant(data as Record<string, unknown>) : null;
  },

  async updateTenant(tenantId: string, patch: Record<string, unknown>): Promise<Tenant | null | undefined> {
    const sb = getSupabaseAdmin();
    if (!sb) return undefined;
    const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    const map: Record<string, string> = {
      ownerName: 'owner_name',
      ownerPhone: 'owner_phone',
      driverName: 'driver_name',
      driverPhone: 'driver_phone',
      upiId: 'upi_id',
      upiName: 'upi_name',
      gstin: 'gstin',
      freeDeliveryMinBags: 'free_delivery_min_bags',
      defaultDeliveryFee: 'default_delivery_fee',
      lowStockLimit: 'low_stock_limit',
      sheetsWebhookUrl: 'sheets_webhook_url',
      greeting: 'greeting',
      invoiceFooter: 'invoice_footer',
    };
    for (const [k, col] of Object.entries(map)) {
      if (k in patch) dbPatch[col] = patch[k];
    }
    const { data, error } = await sb.from('tenants').update(dbPatch).eq('id', tenantId).select('*').maybeSingle();
    if (error) {
      console.error('[Supabase REST] updateTenant:', error.message);
      return undefined;
    }
    return data ? mapTenant(data as Record<string, unknown>) : null;
  },

  async listProducts(tenantId: string): Promise<Product[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb.from('products').select('*').eq('tenant_id', tenantId).order('sku');
    if (error) {
      console.error('[Supabase REST] listProducts:', error.message);
      return null;
    }
    return (data || []).map((r) => mapProduct(r as Record<string, unknown>));
  },

  async updateProduct(
    tenantId: string,
    productId: string,
    patch: Partial<Pick<Product, 'retailPrice' | 'wholesalePrice' | 'stockQty' | 'isActive'>>
  ): Promise<Product | null | undefined> {
    const sb = getSupabaseAdmin();
    if (!sb) return undefined;
    const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.retailPrice !== undefined) dbPatch.retail_price = patch.retailPrice;
    if (patch.wholesalePrice !== undefined) dbPatch.wholesale_price = patch.wholesalePrice;
    if (patch.stockQty !== undefined) dbPatch.stock_qty = patch.stockQty;
    if (patch.isActive !== undefined) dbPatch.is_active = patch.isActive;
    const { data, error } = await sb
      .from('products')
      .update(dbPatch)
      .eq('tenant_id', tenantId)
      .eq('id', productId)
      .select('*')
      .maybeSingle();
    if (error) {
      console.error('[Supabase REST] updateProduct:', error.message);
      return undefined;
    }
    return data ? mapProduct(data as Record<string, unknown>) : null;
  },

  async findOrCreateCustomer(
    tenantId: string,
    input: { phone: string; name?: string; area?: string; address?: string; lat?: number; lng?: number }
  ): Promise<Customer | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data: existing, error } = await sb
      .from('customers')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('phone', input.phone)
      .maybeSingle();
    if (error) {
      console.error('[Supabase REST] findCustomer:', error.message);
      return null;
    }
    if (existing) {
      const c = mapCustomer(existing as Record<string, unknown>);
      if (input.area || input.address || input.lat !== undefined || (input.name && c.name.startsWith('Customer '))) {
        const { data: upd } = await sb
          .from('customers')
          .update({
            name: input.name && c.name.startsWith('Customer ') ? input.name : c.name,
            area: input.area ?? c.area,
            address: input.address ?? c.address,
            lat: input.lat ?? c.lat,
            lng: input.lng ?? c.lng,
          })
          .eq('id', c.id)
          .select('*')
          .single();
        if (upd) return mapCustomer(upd as Record<string, unknown>);
      }
      return c;
    }
    const { data: inserted, error: insErr } = await sb
      .from('customers')
      .insert({
        id: uid('cust'),
        tenant_id: tenantId,
        phone: input.phone,
        name: input.name || `Customer ${input.phone.slice(-4)}`,
        customer_type: 'retail',
        area: input.area || null,
        address: input.address || null,
        lat: input.lat ?? null,
        lng: input.lng ?? null,
      })
      .select('*')
      .single();
    if (insErr) {
      console.error('[Supabase REST] createCustomer:', insErr.message);
      return null;
    }
    return mapCustomer(inserted as Record<string, unknown>);
  },

  async listCustomers(tenantId: string): Promise<Customer[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb
      .from('customers')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false });
    if (error) {
      console.error('[Supabase REST] listCustomers:', error.message);
      return null;
    }
    return (data || []).map((r) => mapCustomer(r as Record<string, unknown>));
  },

  async listOrders(tenantId: string): Promise<Order[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const [oRes, iRes, cRes] = await Promise.all([
      sb.from('orders').select('*').eq('tenant_id', tenantId).order('created_at', { ascending: false }),
      sb.from('order_items').select('*').eq('tenant_id', tenantId),
      sb.from('customers').select('*').eq('tenant_id', tenantId),
    ]);
    if (oRes.error || iRes.error || cRes.error) {
      console.error('[Supabase REST] listOrders:', oRes.error?.message || iRes.error?.message || cRes.error?.message);
      return null;
    }
    const custMap = new Map((cRes.data || []).map((c) => [String(c.id), c as Record<string, unknown>]));
    const itemsByOrder = new Map<string, OrderItem[]>();
    for (const row of iRes.data || []) {
      const r = row as Record<string, unknown>;
      const oid = String(r.order_id);
      const list = itemsByOrder.get(oid) || [];
      list.push({
        id: String(r.id),
        tenantId: String(r.tenant_id),
        orderId: oid,
        productId: String(r.product_id),
        productName: String(r.product_name),
        unitLabel: String(r.unit_label),
        qty: Number(r.qty),
        unitPrice: Number(r.unit_price),
        pricingTier: String(r.pricing_tier) as CustomerType,
        lineTotal: Number(r.line_total),
      });
      itemsByOrder.set(oid, list);
    }
    return (oRes.data || []).map((row) => {
      const o = row as Record<string, unknown>;
      const cust = custMap.get(String(o.customer_id));
      return {
        id: String(o.id),
        tenantId: String(o.tenant_id),
        orderNumber: String(o.order_number),
        customerId: String(o.customer_id),
        customerName: String(cust?.name || 'Customer'),
        customerPhone: String(cust?.phone || ''),
        status: String(o.status) as OrderStatus,
        paymentStatus: String(o.payment_status) as PaymentStatus,
        paymentMethod: String(o.payment_method) as PaymentMethod,
        subtotal: Number(o.subtotal),
        deliveryFee: Number(o.delivery_fee),
        discount: Number(o.discount),
        totalAmount: Number(o.total_amount),
        deliveryArea: (o.delivery_area as string | null) ?? null,
        deliveryAddress: (o.delivery_address as string | null) ?? null,
        deliveryLat: o.delivery_lat == null ? null : Number(o.delivery_lat),
        deliveryLng: o.delivery_lng == null ? null : Number(o.delivery_lng),
        notes: (o.notes as string | null) ?? null,
        sourceChannel: String(o.source_channel || 'whatsapp') as Order['sourceChannel'],
        items: itemsByOrder.get(String(o.id)) || [],
        createdAt: String(o.created_at),
        updatedAt: String(o.updated_at),
      };
    });
  },

  async createOrder(order: Order): Promise<Order | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { error: oErr } = await sb.from('orders').insert({
      id: order.id,
      tenant_id: order.tenantId,
      order_number: order.orderNumber,
      customer_id: order.customerId,
      status: order.status,
      payment_status: order.paymentStatus,
      payment_method: order.paymentMethod,
      subtotal: order.subtotal,
      delivery_fee: order.deliveryFee,
      discount: order.discount,
      total_amount: order.totalAmount,
      delivery_area: order.deliveryArea,
      delivery_address: order.deliveryAddress,
      delivery_lat: order.deliveryLat,
      delivery_lng: order.deliveryLng,
      notes: order.notes,
      source_channel: order.sourceChannel,
    });
    if (oErr) {
      console.error('[Supabase REST] createOrder:', oErr.message);
      return null;
    }
    if (order.items.length > 0) {
      const { error: iErr } = await sb.from('order_items').insert(
        order.items.map((item) => ({
          id: item.id,
          tenant_id: item.tenantId,
          order_id: item.orderId,
          product_id: item.productId,
          product_name: item.productName,
          unit_label: item.unitLabel,
          qty: item.qty,
          unit_price: item.unitPrice,
          pricing_tier: item.pricingTier,
          line_total: item.lineTotal,
        }))
      );
      if (iErr) console.error('[Supabase REST] createOrderItems:', iErr.message);
    }
    return order;
  },

  async updateOrder(
    tenantId: string,
    orderId: string,
    patch: {
      status?: OrderStatus;
      paymentStatus?: PaymentStatus;
      deliveryFee?: number;
      discount?: number;
      totalAmount?: number;
      notes?: string | null;
    }
  ): Promise<boolean> {
    const sb = getSupabaseAdmin();
    if (!sb) return false;
    const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
    if (patch.status !== undefined) dbPatch.status = patch.status;
    if (patch.paymentStatus !== undefined) dbPatch.payment_status = patch.paymentStatus;
    if (patch.deliveryFee !== undefined) dbPatch.delivery_fee = patch.deliveryFee;
    if (patch.discount !== undefined) dbPatch.discount = patch.discount;
    if (patch.totalAmount !== undefined) dbPatch.total_amount = patch.totalAmount;
    if (patch.notes !== undefined) dbPatch.notes = patch.notes;
    const { error } = await sb
      .from('orders')
      .update(dbPatch)
      .eq('tenant_id', tenantId)
      .eq('id', orderId);
    if (error) {
      console.error('[Supabase REST] updateOrder:', error.message);
      return false;
    }
    return true;
  },

  async addMessage(msg: ChatMessage): Promise<boolean> {
    const sb = getSupabaseAdmin();
    if (!sb) return false;
    const { error } = await sb.from('messages').insert({
      id: msg.id,
      tenant_id: msg.tenantId,
      phone: msg.phone,
      role: msg.role,
      direction: msg.direction,
      content: msg.content,
      message_type: msg.messageType,
      meta_json: msg.meta ?? null,
      created_at: msg.createdAt,
    });
    if (error) {
      console.error('[Supabase REST] addMessage:', error.message);
      return false;
    }
    return true;
  },

  async listMessages(tenantId: string, phone: string, limit = 60): Promise<ChatMessage[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb
      .from('messages')
      .select('*')
      .eq('tenant_id', tenantId)
      .eq('phone', phone)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) {
      console.error('[Supabase REST] listMessages:', error.message);
      return null;
    }
    return (data || [])
      .map((row) => {
        const r = row as Record<string, unknown>;
        return {
          id: String(r.id),
          tenantId: String(r.tenant_id),
          phone: String(r.phone),
          role: String(r.role) as MessageRole,
          direction: String(r.direction) as 'inbound' | 'outbound',
          content: String(r.content),
          messageType: String(r.message_type) as MessageType,
          meta: (r.meta_json as MessageMeta | null) ?? null,
          createdAt: String(r.created_at),
        };
      })
      .reverse();
  },

  async getDraft(tenantId: string, phone: string): Promise<ConversationDraft | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb
      .from('conversation_sessions')
      .select('draft_json')
      .eq('tenant_id', tenantId)
      .eq('phone', phone)
      .maybeSingle();
    if (error) {
      console.error('[Supabase REST] getDraft:', error.message);
      return null;
    }
    return (data?.draft_json as ConversationDraft) || {};
  },

  async setDraft(tenantId: string, phone: string, draft: ConversationDraft): Promise<boolean> {
    const sb = getSupabaseAdmin();
    if (!sb) return false;
    const { error } = await sb.from('conversation_sessions').upsert(
      {
        tenant_id: tenantId,
        phone,
        draft_json: { ...draft, lastUpdatedAt: new Date().toISOString() },
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'tenant_id,phone' }
    );
    if (error) {
      console.error('[Supabase REST] setDraft:', error.message);
      return false;
    }
    return true;
  },

  async addEvent(evt: ActivityEvent): Promise<boolean> {
    const sb = getSupabaseAdmin();
    if (!sb) return false;
    const { error } = await sb.from('activity_events').insert({
      id: evt.id,
      tenant_id: evt.tenantId,
      event_type: evt.eventType,
      summary: evt.summary,
      payload_json: evt.payload,
      created_at: evt.createdAt,
    });
    return !error;
  },

  async listEvents(tenantId: string, limit = 25): Promise<ActivityEvent[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb
      .from('activity_events')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return null;
    return (data || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        eventType: String(r.event_type),
        summary: String(r.summary),
        payload: (r.payload_json as Record<string, unknown> | null) ?? null,
        createdAt: String(r.created_at),
      };
    });
  },

  async addJobLog(log: JobLog): Promise<boolean> {
    const sb = getSupabaseAdmin();
    if (!sb) return false;
    const { error } = await sb.from('job_logs').insert({
      id: log.id,
      tenant_id: log.tenantId,
      job_type: log.jobType,
      status: log.status,
      detail: log.detail,
      duration_ms: log.durationMs,
      created_at: log.createdAt,
    });
    return !error;
  },

  async listJobLogs(tenantId: string, limit = 15): Promise<JobLog[] | null> {
    const sb = getSupabaseAdmin();
    if (!sb) return null;
    const { data, error } = await sb
      .from('job_logs')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error) return null;
    return (data || []).map((row) => {
      const r = row as Record<string, unknown>;
      return {
        id: String(r.id),
        tenantId: String(r.tenant_id),
        jobType: String(r.job_type),
        status: String(r.status) as JobLog['status'],
        detail: String(r.detail),
        durationMs: Number(r.duration_ms),
        createdAt: String(r.created_at),
      };
    });
  },
};
