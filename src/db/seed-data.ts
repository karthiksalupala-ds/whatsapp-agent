import type {
  Tenant,
  Product,
  Customer,
  Order,
  ChatMessage,
  ActivityEvent,
  JobLog,
} from '@/lib/types';

export interface LocalDbState {
  tenants: Tenant[];
  products: Product[];
  customers: Customer[];
  orders: Order[];
  messages: ChatMessage[];
  sessions: Record<string, Record<string, unknown>>; // key: `${tenantId}:${phone}`
  events: ActivityEvent[];
  jobs: JobLog[];
  orderSeq: Record<string, number>;
}

const now = () => new Date().toISOString();
const hoursAgo = (h: number) => new Date(Date.now() - h * 3600_000).toISOString();

export const RICE_MILL_TENANT_ID = 'sri-laxmi-rice-mill';
export const DEMO_CUSTOMER_PHONE = '+919848011223';
export const DEMO_OWNER_PHONE = '+919900055441';
export const DEMO_DRIVER_PHONE = '+919701122334';

export function buildSeedState(): LocalDbState {
  const tenants: Tenant[] = [
    {
      id: RICE_MILL_TENANT_ID,
      name: 'Sri Laxmi Rice Mill',
      businessType: 'rice_mill',
      city: 'Hyderabad',
      ownerName: 'Ramesh Rao',
      ownerPhone: DEMO_OWNER_PHONE,
      driverName: 'Srinivas (Tempo)',
      driverPhone: DEMO_DRIVER_PHONE,
      whatsappPhoneId: null,
      upiId: 'srilaxmiricemill@upi',
      upiName: 'Sri Laxmi Rice Mill',
      gstin: null,
      currency: 'INR',
      languages: ['en', 'te', 'hi', 'tenglish'],
      greeting:
        'Namaskaram! Sri Laxmi Rice Mill, Hyderabad. Send a voice note or text in Telugu, Hindi, or English to check today’s bag rates and order.',
      systemPrompt:
        'You are the WhatsApp order & operations assistant for Sri Laxmi Rice Mill in Hyderabad. Understand mixed Telugu, Tenglish, Hindi, and English. Always quote accurate retail vs wholesale prices based on bag count (wholesale applies at each product wholesale_min_qty). Free delivery above free_delivery_min_bags; otherwise the owner confirms delivery charge during approval. Never confirm final dispatch without owner approval.',
      enabledTools: [
        'get_catalog',
        'quote_order',
        'create_order_draft',
        'approve_order',
        'reject_order',
        'update_price',
        'update_stock',
        'dispatch_order',
        'business_summary',
      ],
      lowStockLimit: 18,
      freeDeliveryMinBags: 5,
      defaultDeliveryFee: 80,
      invoiceFooter: 'Freshly milled in Telangana · Same-day & next-day Hyderabad delivery',
      sheetsWebhookUrl: null,
      isActive: true,
      createdAt: hoursAgo(72),
      updatedAt: now(),
    },
    {
      id: 'deccan-diagnostics-preview',
      name: 'Deccan Diagnostics Lab',
      businessType: 'diagnostics_lab',
      city: 'Hyderabad',
      ownerName: 'Dr. Srinivas (Bava)',
      ownerPhone: '+919866009911',
      driverName: 'Phlebotomist Desk',
      driverPhone: '+919866009922',
      whatsappPhoneId: null,
      upiId: 'deccandiagnostics@upi',
      upiName: 'Deccan Diagnostics Lab',
      gstin: null,
      currency: 'INR',
      languages: ['en', 'te', 'hi'],
      greeting:
        'Welcome to Deccan Diagnostics (Phase 4 Preview). Prescription booking, home sample collection, and verified report delivery will run on this exact engine.',
      systemPrompt:
        'Phase 4 planned tenant. Assist strictly with test quotes, slot booking, and verified PDF report delivery — never interpret medical results or diagnose.',
      enabledTools: [
        'get_test_catalog',
        'read_prescription_image',
        'book_home_collection',
        'assign_phlebotomist',
        'send_verified_report',
      ],
      lowStockLimit: 5,
      freeDeliveryMinBags: 0,
      defaultDeliveryFee: 0,
      invoiceFooter: 'Phase 4 planned pilot — booking & logistics only.',
      sheetsWebhookUrl: null,
      isActive: false,
      createdAt: hoursAgo(24),
      updatedAt: hoursAgo(24),
    },
  ];

  const products: Product[] = [
    {
      id: 'prod_sm25',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'SM-OLD-25',
      name: 'Sona Masoori (Old)',
      category: 'Daily Rice',
      unitLabel: '25kg bag',
      retailPrice: 1450,
      wholesalePrice: 1380,
      wholesaleMinQty: 5,
      stockQty: 64,
      isActive: true,
      aliases: ['sona', 'sona masoori', 'sonamasoori', 'masoori', 'sm', '25kg sona'],
      updatedAt: hoursAgo(4),
    },
    {
      id: 'prod_sm50',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'SM-OLD-50',
      name: 'Sona Masoori (Old)',
      category: 'Daily Rice',
      unitLabel: '50kg bag',
      retailPrice: 2850,
      wholesalePrice: 2720,
      wholesaleMinQty: 4,
      stockQty: 32,
      isActive: true,
      aliases: ['sona 50', '50kg sona', 'sona masoori 50'],
      updatedAt: hoursAgo(4),
    },
    {
      id: 'prod_hmt25',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'HMT-KLM-25',
      name: 'HMT Kolam Premium',
      category: 'Daily Rice',
      unitLabel: '25kg bag',
      retailPrice: 1580,
      wholesalePrice: 1500,
      wholesaleMinQty: 5,
      stockQty: 41,
      isActive: true,
      aliases: ['hmt', 'kolam', 'hmt kolam'],
      updatedAt: hoursAgo(6),
    },
    {
      id: 'prod_bas25',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'BAS-EVD-25',
      name: 'Basmati Everyday',
      category: 'Biryani & Hotels',
      unitLabel: '25kg bag',
      retailPrice: 2650,
      wholesalePrice: 2490,
      wholesaleMinQty: 3,
      stockQty: 14, // Low stock to surface live alert
      isActive: true,
      aliases: ['basmati', 'biryani', 'biryani rice', 'basmathi'],
      updatedAt: hoursAgo(8),
    },
    {
      id: 'prod_bld50',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'TLG-BLD-50',
      name: 'Telangana Boiled Rice',
      category: 'Wholesale',
      unitLabel: '50kg bag',
      retailPrice: 2150,
      wholesalePrice: 2020,
      wholesaleMinQty: 5,
      stockQty: 48,
      isActive: true,
      aliases: ['boiled', 'uppudu', 'parboiled', 'telangana boiled'],
      updatedAt: hoursAgo(10),
    },
    {
      id: 'prod_brn10',
      tenantId: RICE_MILL_TENANT_ID,
      sku: 'BRN-HND-10',
      name: 'Single Polish Brown Rice',
      category: 'Health',
      unitLabel: '10kg bag',
      retailPrice: 680,
      wholesalePrice: 620,
      wholesaleMinQty: 5,
      stockQty: 11, // Low stock
      isActive: true,
      aliases: ['brown', 'brown rice', 'single polish', 'diet rice'],
      updatedAt: hoursAgo(12),
    },
  ];

  const customers: Customer[] = [
    {
      id: 'cust_demo',
      tenantId: RICE_MILL_TENANT_ID,
      phone: DEMO_CUSTOMER_PHONE,
      name: 'Venkatesh Kirana',
      customerType: 'wholesale',
      area: 'Kukatpally (KPHB)',
      address: 'Shop 14, Phase 3, KPHB Colony, Hyderabad',
      lat: 17.4948,
      lng: 78.3996,
      notes: 'Regular weekly wholesale buyer',
      createdAt: hoursAgo(48),
    },
    {
      id: 'cust_anjali',
      tenantId: RICE_MILL_TENANT_ID,
      phone: '+919849055661',
      name: 'Anjali Reddy',
      customerType: 'retail',
      area: 'Madhapur',
      address: 'Flat 302, Green Park Residency, Madhapur',
      lat: 17.4483,
      lng: 78.3915,
      notes: 'Prefers morning delivery',
      createdAt: hoursAgo(36),
    },
    {
      id: 'cust_hotel',
      tenantId: RICE_MILL_TENANT_ID,
      phone: '+919000123456',
      name: 'Deccan Spice Kitchen',
      customerType: 'wholesale',
      area: 'Miyapur',
      address: 'Plot 22, Miyapur X Roads, Hyderabad',
      lat: 17.4968,
      lng: 78.3614,
      notes: 'Hotel bulk buyer — Basmati & Sona',
      createdAt: hoursAgo(24),
    },
  ];

  const orders: Order[] = [
    {
      id: 'ord_101',
      tenantId: RICE_MILL_TENANT_ID,
      orderNumber: 'SLM-101',
      customerId: 'cust_hotel',
      customerName: 'Deccan Spice Kitchen',
      customerPhone: '+919000123456',
      status: 'delivered',
      paymentStatus: 'paid',
      paymentMethod: 'upi',
      subtotal: 12450,
      deliveryFee: 0,
      discount: 0,
      totalAmount: 12450,
      deliveryArea: 'Miyapur',
      deliveryAddress: 'Plot 22, Miyapur X Roads, Hyderabad',
      deliveryLat: 17.4968,
      deliveryLng: 78.3614,
      notes: 'Free delivery applied (5+ bags wholesale)',
      sourceChannel: 'whatsapp',
      items: [
        {
          id: 'oi_101_1',
          tenantId: RICE_MILL_TENANT_ID,
          orderId: 'ord_101',
          productId: 'prod_bas25',
          productName: 'Basmati Everyday',
          unitLabel: '25kg bag',
          qty: 5,
          unitPrice: 2490,
          pricingTier: 'wholesale',
          lineTotal: 12450,
        },
      ],
      createdAt: hoursAgo(5),
      updatedAt: hoursAgo(2),
    },
    {
      id: 'ord_102',
      tenantId: RICE_MILL_TENANT_ID,
      orderNumber: 'SLM-102',
      customerId: 'cust_anjali',
      customerName: 'Anjali Reddy',
      customerPhone: '+919849055661',
      status: 'out_for_delivery',
      paymentStatus: 'unpaid',
      paymentMethod: 'cod',
      subtotal: 2980,
      deliveryFee: 80,
      discount: 0,
      totalAmount: 3060,
      deliveryArea: 'Madhapur',
      deliveryAddress: 'Flat 302, Green Park Residency, Madhapur',
      deliveryLat: 17.4483,
      deliveryLng: 78.3915,
      notes: 'Call at gate before unloading',
      sourceChannel: 'whatsapp',
      items: [
        {
          id: 'oi_102_1',
          tenantId: RICE_MILL_TENANT_ID,
          orderId: 'ord_102',
          productId: 'prod_sm25',
          productName: 'Sona Masoori (Old)',
          unitLabel: '25kg bag',
          qty: 2,
          unitPrice: 1450,
          pricingTier: 'retail',
          lineTotal: 2900,
        },
      ],
      createdAt: hoursAgo(3),
      updatedAt: hoursAgo(1),
    },
    {
      id: 'ord_103',
      tenantId: RICE_MILL_TENANT_ID,
      orderNumber: 'SLM-103',
      customerId: 'cust_demo',
      customerName: 'Venkatesh Kirana',
      customerPhone: DEMO_CUSTOMER_PHONE,
      status: 'approved',
      paymentStatus: 'paid',
      paymentMethod: 'upi',
      subtotal: 8280,
      deliveryFee: 0,
      discount: 0,
      totalAmount: 8280,
      deliveryArea: 'Kukatpally (KPHB)',
      deliveryAddress: 'Shop 14, Phase 3, KPHB Colony, Hyderabad',
      deliveryLat: 17.4948,
      deliveryLng: 78.3996,
      notes: 'Ordered via Telugu voice note',
      sourceChannel: 'simulator',
      items: [
        {
          id: 'oi_103_1',
          tenantId: RICE_MILL_TENANT_ID,
          orderId: 'ord_103',
          productId: 'prod_sm25',
          productName: 'Sona Masoori (Old)',
          unitLabel: '25kg bag',
          qty: 6,
          unitPrice: 1380,
          pricingTier: 'wholesale',
          lineTotal: 8280,
        },
      ],
      createdAt: hoursAgo(1.5),
      updatedAt: hoursAgo(1.2),
    },
  ];

  // Fix subtotal/total consistency for ord_102
  orders[1].subtotal = 2900;
  orders[1].totalAmount = 2980;

  const messages: ChatMessage[] = [
    {
      id: 'msg_seed_1',
      tenantId: RICE_MILL_TENANT_ID,
      phone: DEMO_CUSTOMER_PHONE,
      role: 'agent',
      direction: 'outbound',
      content:
        'Namaskaram! 🙏 Welcome to Sri Laxmi Rice Mill, Hyderabad.\n\nSend a *text or voice note* in Telugu, Hindi, or English — or tap a quick option below.',
      messageType: 'interactive',
      meta: {
        engine: 'system',
        buttons: [
          { id: 'cmd_catalog', title: "Today's Rates" },
          { id: 'cmd_sample_order', title: '6 Sona 25kg' },
        ],
      },
      createdAt: hoursAgo(2),
    },
    {
      id: 'msg_seed_owner_1',
      tenantId: RICE_MILL_TENANT_ID,
      phone: DEMO_OWNER_PHONE,
      role: 'agent',
      direction: 'outbound',
      content:
        '👋 Owner Desk active for *Sri Laxmi Rice Mill*.\n\nEvery customer order will land here with *Approve / Reject* buttons. You can also message:\n• `Sona Masoori 25kg 1480 chey`\n• `today orders`\n• `low stock`',
      messageType: 'text',
      meta: { engine: 'system' },
      createdAt: hoursAgo(2),
    },
    {
      id: 'msg_seed_driver_1',
      tenantId: RICE_MILL_TENANT_ID,
      phone: DEMO_DRIVER_PHONE,
      role: 'agent',
      direction: 'outbound',
      content:
        '🚚 Dispatch channel ready for *Srinivas (Tempo)*. Orders marked *Dispatch* will show customer address, pin & bag count here.',
      messageType: 'text',
      meta: { engine: 'system' },
      createdAt: hoursAgo(2),
    },
  ];

  const events: ActivityEvent[] = [
    {
      id: 'evt_1',
      tenantId: RICE_MILL_TENANT_ID,
      eventType: 'order_delivered',
      summary: 'SLM-101 delivered to Deccan Spice Kitchen (₹12,450 · UPI Paid)',
      payload: { orderNumber: 'SLM-101' },
      createdAt: hoursAgo(2),
    },
    {
      id: 'evt_2',
      tenantId: RICE_MILL_TENANT_ID,
      eventType: 'order_dispatched',
      summary: 'SLM-102 dispatched to Madhapur via Srinivas (Tempo)',
      payload: { orderNumber: 'SLM-102' },
      createdAt: hoursAgo(1),
    },
    {
      id: 'evt_3',
      tenantId: RICE_MILL_TENANT_ID,
      eventType: 'low_stock',
      summary: 'Low stock alert: Basmati Everyday (14 bags) & Brown Rice (11 bags)',
      payload: null,
      createdAt: hoursAgo(0.5),
    },
  ];

  const jobs: JobLog[] = [
    {
      id: 'job_1',
      tenantId: RICE_MILL_TENANT_ID,
      jobType: 'invoice.pdf',
      status: 'done',
      detail: 'Generated PDF bill + UPI QR for SLM-103',
      durationMs: 142,
      createdAt: hoursAgo(1.2),
    },
    {
      id: 'job_2',
      tenantId: RICE_MILL_TENANT_ID,
      jobType: 'driver.notify',
      status: 'done',
      detail: 'Sent Madhapur route alert for SLM-102',
      durationMs: 68,
      createdAt: hoursAgo(1),
    },
  ];

  return {
    tenants,
    products,
    customers,
    orders,
    messages,
    sessions: {},
    events,
    jobs,
    orderSeq: { [RICE_MILL_TENANT_ID]: 103 },
  };
}
