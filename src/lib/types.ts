export type OrderStatus =
  | 'awaiting_approval'
  | 'approved'
  | 'packed'
  | 'out_for_delivery'
  | 'delivered'
  | 'rejected';

export type PaymentStatus = 'unpaid' | 'paid';
export type PaymentMethod = 'upi' | 'cod';
export type CustomerType = 'retail' | 'wholesale';
export type MessageRole = 'customer' | 'owner' | 'driver' | 'agent' | 'system';
export type MessageDirection = 'inbound' | 'outbound';
export type MessageType = 'text' | 'voice' | 'location' | 'interactive' | 'document';

export interface Tenant {
  id: string;
  name: string;
  businessType: 'rice_mill' | 'diagnostics_lab' | string;
  city: string;
  ownerName: string;
  ownerPhone: string;
  driverName: string | null;
  driverPhone: string | null;
  whatsappPhoneId: string | null;
  upiId: string;
  upiName: string;
  gstin: string | null;
  currency: string;
  languages: string[];
  greeting: string;
  systemPrompt: string;
  enabledTools: string[];
  lowStockLimit: number;
  freeDeliveryMinBags: number;
  defaultDeliveryFee: number;
  invoiceFooter: string;
  sheetsWebhookUrl: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface Product {
  id: string;
  tenantId: string;
  sku: string;
  name: string;
  category: string;
  unitLabel: string;
  retailPrice: number;
  wholesalePrice: number;
  wholesaleMinQty: number;
  stockQty: number;
  isActive: boolean;
  aliases: string[];
  updatedAt: string;
}

export interface Customer {
  id: string;
  tenantId: string;
  phone: string;
  name: string;
  customerType: CustomerType;
  area: string | null;
  address: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
  createdAt: string;
}

export interface OrderItem {
  id: string;
  tenantId: string;
  orderId: string;
  productId: string;
  productName: string;
  unitLabel: string;
  qty: number;
  unitPrice: number;
  pricingTier: CustomerType;
  lineTotal: number;
}

export interface Order {
  id: string;
  tenantId: string;
  orderNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentMethod: PaymentMethod;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  totalAmount: number;
  deliveryArea: string | null;
  deliveryAddress: string | null;
  deliveryLat: number | null;
  deliveryLng: number | null;
  notes: string | null;
  sourceChannel: 'whatsapp' | 'simulator' | 'dashboard';
  items: OrderItem[];
  createdAt: string;
  updatedAt: string;
}

export interface InteractiveButton {
  id: string;
  title: string;
}

export interface InteractiveListRow {
  id: string;
  title: string;
  description?: string;
}

export interface InteractiveListSection {
  title: string;
  rows: InteractiveListRow[];
}

export interface InteractiveListMenu {
  buttonLabel: string;
  sections: InteractiveListSection[];
}

export interface MessageMeta {
  buttons?: InteractiveButton[];
  listMenu?: InteractiveListMenu;
  header?: string;
  headerImageUrl?: string;
  imageUrl?: string;
  qrImageUrl?: string;
  requestLocation?: boolean;
  footer?: string;
  invoiceUrl?: string;
  invoiceFilename?: string;
  upiLink?: string;
  location?: { lat: number; lng: number; label?: string };
  orderId?: string;
  orderNumber?: string;
  engine?: 'gemini' | 'openrouter' | 'local-engine' | 'system';
  transcribedFromVoice?: boolean;
  voiceDurationSec?: number;
  driverNotified?: boolean;
  [key: string]: unknown;
}

export interface ChatMessage {
  id: string;
  tenantId: string;
  phone: string;
  role: MessageRole;
  direction: MessageDirection;
  content: string;
  messageType: MessageType;
  meta: MessageMeta | null;
  createdAt: string;
}

export interface DraftCartItem {
  productId: string;
  qty: number;
}

export type DraftStage =
  | 'idle'
  | 'awaiting_qty'
  | 'awaiting_area'
  | 'awaiting_payment'
  | 'awaiting_confirm';

export interface ConversationDraft {
  items?: DraftCartItem[];
  pendingProductId?: string;
  pendingQty?: number;
  stage?: DraftStage;
  deliveryArea?: string;
  deliveryAddress?: string;
  deliveryLat?: number;
  deliveryLng?: number;
  awaitingConfirmation?: boolean;
  paymentMethod?: PaymentMethod;
  lang?: 'en' | 'te';
  lastUpdatedAt?: string;
}

export interface ActivityEvent {
  id: string;
  tenantId: string;
  eventType: string;
  summary: string;
  payload: Record<string, unknown> | null;
  createdAt: string;
}

export interface JobLog {
  id: string;
  tenantId: string;
  jobType: string;
  status: 'queued' | 'done' | 'failed';
  detail: string;
  durationMs: number;
  createdAt: string;
}

export interface SystemHealth {
  dbMode: 'supabase-postgres' | 'supabase-rest' | 'local-demo-store';
  aiMode: 'gemini-ai-sdk' | 'openrouter' | 'local-parser';
  aiModel: string;
  whatsappMode: 'meta-cloud-api' | 'simulator-only';
  sheetsConfigured: boolean;
  passcodeProtected: boolean;
}

export interface DashboardSnapshot {
  tenant: Tenant;
  tenants: Pick<Tenant, 'id' | 'name' | 'businessType' | 'city' | 'isActive'>[];
  stats: {
    todayRevenue: number;
    todayOrders: number;
    awaitingApproval: number;
    pendingPaymentAmount: number;
    pendingPaymentCount: number;
    lowStockCount: number;
    totalBagsInStock: number;
  };
  products: Product[];
  orders: Order[];
  customers: Customer[];
  messages: {
    customerPhone: string;
    customerMessages: ChatMessage[];
    ownerMessages: ChatMessage[];
    driverMessages: ChatMessage[];
  };
  events: ActivityEvent[];
  jobs: JobLog[];
  health: SystemHealth;
}

export interface InboundMessageInput {
  tenantId: string;
  fromPhone: string;
  fromName?: string;
  text?: string;
  messageType?: MessageType;
  buttonId?: string;
  location?: { lat: number; lng: number; label?: string };
  audioBase64?: string;
  audioMimeType?: string;
  voiceTranscript?: string;
  voiceDurationSec?: number;
  sourceChannel: 'whatsapp' | 'simulator';
}

export interface InboundProcessResult {
  latencyMs: number;
  engine: 'gemini' | 'openrouter' | 'local-engine';
  replies: ChatMessage[];
  ownerAlerts: ChatMessage[];
  driverAlerts: ChatMessage[];
  order?: Order;
}
