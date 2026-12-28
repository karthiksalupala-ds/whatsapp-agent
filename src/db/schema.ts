import {
  pgTable,
  text,
  integer,
  boolean,
  numeric,
  doublePrecision,
  jsonb,
  timestamp,
  primaryKey,
  uniqueIndex,
  index,
} from 'drizzle-orm/pg-core';

// Production Multi-Tenant Supabase Postgres Schema (Drizzle ORM)
// Every table is strictly scoped by tenant_id so Rice Mill, Diagnostics Lab,
// and future SaaS businesses share one platform engine safely.

export const tenants = pgTable('tenants', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  businessType: text('business_type').notNull(),
  city: text('city').notNull().default('Hyderabad'),
  ownerName: text('owner_name').notNull(),
  ownerPhone: text('owner_phone').notNull(),
  driverName: text('driver_name'),
  driverPhone: text('driver_phone'),
  whatsappPhoneId: text('whatsapp_phone_id'),
  upiId: text('upi_id').notNull(),
  upiName: text('upi_name').notNull(),
  gstin: text('gstin'),
  currency: text('currency').notNull().default('INR'),
  languages: jsonb('languages').$type<string[]>().notNull().default(['en', 'te', 'hi']),
  greeting: text('greeting').notNull(),
  systemPrompt: text('system_prompt').notNull(),
  enabledTools: jsonb('enabled_tools').$type<string[]>().notNull().default([]),
  lowStockLimit: integer('low_stock_limit').notNull().default(15),
  freeDeliveryMinBags: integer('free_delivery_min_bags').notNull().default(5),
  defaultDeliveryFee: integer('default_delivery_fee').notNull().default(80),
  invoiceFooter: text('invoice_footer').notNull().default('Thank you for ordering with us!'),
  sheetsWebhookUrl: text('sheets_webhook_url'),
  isActive: boolean('is_active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const products = pgTable(
  'products',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    sku: text('sku').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    unitLabel: text('unit_label').notNull(),
    retailPrice: numeric('retail_price', { precision: 10, scale: 2 }).notNull(),
    wholesalePrice: numeric('wholesale_price', { precision: 10, scale: 2 }).notNull(),
    wholesaleMinQty: integer('wholesale_min_qty').notNull().default(5),
    stockQty: integer('stock_qty').notNull().default(0),
    isActive: boolean('is_active').notNull().default(true),
    aliases: jsonb('aliases').$type<string[]>().notNull().default([]),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_products_tenant_sku').on(t.tenantId, t.sku),
    index('idx_products_tenant').on(t.tenantId),
  ]
);

export const customers = pgTable(
  'customers',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    name: text('name').notNull(),
    customerType: text('customer_type').notNull().default('retail'),
    area: text('area'),
    address: text('address'),
    lat: doublePrecision('lat'),
    lng: doublePrecision('lng'),
    notes: text('notes'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex('uq_customers_tenant_phone').on(t.tenantId, t.phone)]
);

export const orders = pgTable(
  'orders',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    orderNumber: text('order_number').notNull(),
    customerId: text('customer_id')
      .notNull()
      .references(() => customers.id),
    status: text('status').notNull().default('awaiting_approval'),
    paymentStatus: text('payment_status').notNull().default('unpaid'),
    paymentMethod: text('payment_method').notNull().default('upi'),
    subtotal: numeric('subtotal', { precision: 10, scale: 2 }).notNull(),
    deliveryFee: numeric('delivery_fee', { precision: 10, scale: 2 }).notNull().default('0'),
    discount: numeric('discount', { precision: 10, scale: 2 }).notNull().default('0'),
    totalAmount: numeric('total_amount', { precision: 10, scale: 2 }).notNull(),
    deliveryArea: text('delivery_area'),
    deliveryAddress: text('delivery_address'),
    deliveryLat: doublePrecision('delivery_lat'),
    deliveryLng: doublePrecision('delivery_lng'),
    notes: text('notes'),
    sourceChannel: text('source_channel').notNull().default('whatsapp'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex('uq_orders_tenant_number').on(t.tenantId, t.orderNumber),
    index('idx_orders_tenant_status').on(t.tenantId, t.status, t.createdAt),
  ]
);

export const orderItems = pgTable('order_items', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  orderId: text('order_id')
    .notNull()
    .references(() => orders.id, { onDelete: 'cascade' }),
  productId: text('product_id')
    .notNull()
    .references(() => products.id),
  productName: text('product_name').notNull(),
  unitLabel: text('unit_label').notNull(),
  qty: integer('qty').notNull(),
  unitPrice: numeric('unit_price', { precision: 10, scale: 2 }).notNull(),
  pricingTier: text('pricing_tier').notNull(),
  lineTotal: numeric('line_total', { precision: 10, scale: 2 }).notNull(),
});

export const messages = pgTable(
  'messages',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    role: text('role').notNull(),
    direction: text('direction').notNull(),
    content: text('content').notNull(),
    messageType: text('message_type').notNull().default('text'),
    metaJson: jsonb('meta_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_messages_tenant_phone').on(t.tenantId, t.phone, t.createdAt)]
);

export const conversationSessions = pgTable(
  'conversation_sessions',
  {
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    phone: text('phone').notNull(),
    draftJson: jsonb('draft_json').$type<Record<string, unknown>>().notNull().default({}),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.phone] })]
);

export const activityEvents = pgTable(
  'activity_events',
  {
    id: text('id').primaryKey(),
    tenantId: text('tenant_id')
      .notNull()
      .references(() => tenants.id, { onDelete: 'cascade' }),
    eventType: text('event_type').notNull(),
    summary: text('summary').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown> | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('idx_events_tenant_created').on(t.tenantId, t.createdAt)]
);

export const jobLogs = pgTable('job_logs', {
  id: text('id').primaryKey(),
  tenantId: text('tenant_id')
    .notNull()
    .references(() => tenants.id, { onDelete: 'cascade' }),
  jobType: text('job_type').notNull(),
  status: text('status').notNull(),
  detail: text('detail').notNull(),
  durationMs: integer('duration_ms').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
