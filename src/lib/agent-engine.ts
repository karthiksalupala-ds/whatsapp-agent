import { ToolLoopAgent, isStepCount, tool } from 'ai';
import { createGoogle } from '@ai-sdk/google';
import { z } from 'zod';
import { repo } from '@/db/repository';
import { appConfig, isGeminiConfigured, isOpenRouterConfigured } from './config';
import {
  approveOrderWorkflow,
  buildOwnerSummaryText,
  calculateQuote,
  dispatchOrderWorkflow,
  formatCatalogText,
  markDeliveredWorkflow,
  markPaidWorkflow,
  rejectOrderWorkflow,
  submitOrderAndAlertOwner,
} from './workflows';
import { HYDERABAD_LOCATIONS } from './utils';
import { sendWhatsAppCloudMessage } from './whatsapp-cloud';
import type {
  ChatMessage,
  ConversationDraft,
  InboundMessageInput,
  InboundProcessResult,
  InteractiveButton,
  InteractiveListMenu,
  PaymentMethod,
  Product,
  Tenant,
} from './types';

function normalizeTypoText(text: string): string {
  return text
    .toLowerCase()
    .replace(/\b2t\s*kg\b/g, '25kg') // real user typo from screenshot: "2tkg" -> "25kg"
    .replace(/\b2\s*5\s*kg\b/g, '25kg')
    .replace(/\b5\s*0\s*kg\b/g, '50kg')
    .replace(/\b1\s*0\s*kg\b/g, '10kg')
    .replace(/\bsona\s*mas+o+r+i+\b/g, 'sona masoori')
    .replace(/\bbas+m+a+t+h*i+\b/g, 'basmati');
}

function matchProductInText(text: string, products: Product[]): Product | null {
  const lower = normalizeTypoText(text);
  const wants50 = /\b50\s*k?g?\b/.test(lower);
  const wants10 = /\b10\s*k?g?\b/.test(lower);
  const wants25 = /\b25\s*k?g?\b/.test(lower);

  const candidates = products.filter((p) => p.isActive);
  let best: { product: Product; score: number } | null = null;

  for (const p of candidates) {
    let score = 0;
    const pName = p.name.toLowerCase();
    if (lower.includes(pName)) score += 6;
    for (const alias of p.aliases) {
      if (lower.includes(alias.toLowerCase())) {
        score = Math.max(score, alias.length >= 6 ? 5 : 3);
      }
    }
    if (score === 0) continue;

    if (wants50 && p.unitLabel.includes('50')) score += 4;
    else if (wants10 && p.unitLabel.includes('10')) score += 4;
    else if (wants25 && p.unitLabel.includes('25')) score += 4;
    else if (!wants50 && !wants10 && !wants25 && p.unitLabel.includes('25')) score += 1;

    if (!best || score > best.score) {
      best = { product: p, score };
    }
  }
  return best?.product || null;
}

function parseExplicitQuantity(text: string): number | null {
  const cleaned = normalizeTypoText(text)
    .replace(/\b(10|25|50)\s*kg\b/gi, '')
    .replace(/\b(?:rs\.?|inr|₹)\s*\d{3,5}\b/gi, '')
    .replace(/\b\d{4,6}\b/g, ''); // ignore prices / pincodes

  const m1 = cleaned.match(/(\d+)\s*(?:bags?|bag|బాగ్స్?|బస్తాలు?|బస్తా|basta|pack|qty|kavali|kavale|pampandi)/i);
  if (m1) return Math.min(200, Math.max(1, Number(m1[1])));

  const m2 = cleaned.match(/^\s*(\d{1,3})\s*$/);
  if (m2) return Math.min(200, Math.max(1, Number(m2[1])));

  const m3 = cleaned.match(/\b([1-9]\d?)\b/);
  if (m3) return Math.min(200, Math.max(1, Number(m3[1])));

  if (/\b(oka|one)\b/i.test(cleaned)) return 1;
  if (/\b(rendu|two)\b/i.test(cleaned)) return 2;
  if (/\b(moodu|three)\b/i.test(cleaned)) return 3;
  if (/\b(nalugu|four)\b/i.test(cleaned)) return 4;
  if (/\b(aidu|five)\b/i.test(cleaned)) return 5;
  return null;
}

function detectHyderabadArea(text: string): { label: string; lat?: number; lng?: number } | null {
  const lower = text.toLowerCase();
  const hints: Array<{ match: RegExp; area: string }> = [
    { match: /\b(uppal|boduppal|peerzadiguda)\b/i, area: 'Uppal, Hyderabad' },
    { match: /\b(kukatpally|kphb)\b/i, area: 'Kukatpally (KPHB)' },
    { match: /\b(miyapur|bachupally|nizampet)\b/i, area: 'Miyapur' },
    { match: /\b(madhapur|hitec|kondapur)\b/i, area: 'Madhapur' },
    { match: /\b(banjara|jubilee)\b/i, area: 'Banjara Hills' },
    { match: /\b(secunderabad|begumpet|tarnaka|malkajgiri)\b/i, area: 'Secunderabad' },
    { match: /\b(lb\s*nagar|lbnagar|dilsukhnagar|vanasthalipuram)\b/i, area: 'LB Nagar' },
    { match: /\b(ameerpet|sr\s*nagar|punjagutta)\b/i, area: 'Ameerpet' },
    { match: /\b(gachibowli|manikonda|tolichowki)\b/i, area: 'Gachibowli' },
    { match: /\b(mehdipatnam|attapur|rajendranagar)\b/i, area: 'Mehdipatnam' },
    { match: /\b(charminar|old city|malakpet|koti)\b/i, area: 'Old City, Hyderabad' },
  ];
  for (const h of hints) {
    if (h.match.test(lower)) {
      const coords = HYDERABAD_LOCATIONS.find((l) =>
        l.label.toLowerCase().includes(h.area.split(/[ ,]/)[0].toLowerCase())
      );
      return { label: h.area, lat: coords?.lat, lng: coords?.lng };
    }
  }
  if (/hyderabad/i.test(lower) && text.trim().length <= 80) {
    return { label: text.trim().replace(/[,\s]+$/, '') };
  }
  return null;
}

function detectPaymentMethod(text: string): PaymentMethod | undefined {
  const lower = text.toLowerCase().trim();
  if (/\b(cod|cash|cash on delivery|door|offline|డెలివరీ)\b/i.test(lower)) return 'cod';
  if (/\b(upi|online|gpay|google pay|phonepe|phone pe|paytm|qr|bank|digital)\b/i.test(lower))
    return 'upi';
  return undefined;
}

function isAffirmative(text: string): boolean {
  return /^(yes|yeah|yep|yup|ok|okay|confirm|done|sure|avunu|chey|cheyandi|ha|haa|proceed|place order|book)\b/i.test(
    text.trim()
  );
}

function isGreeting(text: string): boolean {
  return /^(hi|hii+|hello|hey|namaste|namaskaram|start|menu|home|good morning|good evening)\b/i.test(
    text.trim()
  );
}

function buildCatalogListMenu(products: Product[]): InteractiveListMenu {
  const rows = products
    .filter((p) => p.isActive)
    .slice(0, 10)
    .map((p) => {
      const shortName = `${p.name.replace(' (Old)', '').replace(' Premium', '').replace('Single Polish ', '')} ${p.unitLabel.replace(' bag', '')}`.slice(
        0,
        24
      );
      return {
        id: `pick_${p.id}`,
        title: shortName,
        description: `₹${p.retailPrice.toLocaleString('en-IN')} · ₹${p.wholesalePrice.toLocaleString('en-IN')} (${p.wholesaleMinQty}+) · ${p.stockQty} left`.slice(
          0,
          72
        ),
      };
    });
  return {
    buttonLabel: 'Choose Rice',
    sections: [{ title: 'Fresh Rice Varieties', rows }],
  };
}

function formatCartBlock(tenant: Tenant, products: Product[], draft: ConversationDraft): string {
  if (!draft.items || draft.items.length === 0) return '';
  const q = calculateQuote(tenant, products, draft.items);
  const lines = q.lines.map(
    (l) =>
      `• ${l.qty}× *${l.product.name}* (${l.product.unitLabel.replace(' bag', '')}) — ₹${l.lineTotal.toLocaleString('en-IN')}${l.pricingTier === 'wholesale' ? ' _wholesale_' : ''}`
  );
  return [
    ...lines,
    `Delivery: ${q.deliveryFee === 0 ? '*FREE*' : `₹${q.deliveryFee}`}`,
    `*Total: ₹${q.totalAmount.toLocaleString('en-IN')}*`,
    draft.deliveryArea ? `📍 ${draft.deliveryArea}` : null,
    draft.paymentMethod ? `💳 ${draft.paymentMethod === 'upi' ? 'UPI / Online' : 'Cash on Delivery'}` : null,
  ]
    .filter((x): x is string => x !== null)
    .join('\n');
}

function isDirectCatalogRequest(rawText: string): boolean {
  const lower = normalizeTypoText(rawText).trim();
  // Never hijack advisory, health, comparison, cooking, or multi-word open questions!
  if (
    /\b(best|good|better|sugar|diabet|health|weight|diet|elder|old\s*people|patient|kid|child|which|diff|difference|compare|vs|recommend|suggest|why|when|how|time|evening|morning|discount|bulk|biryani|idli|dosa|soft|sticky|cook|water|doctor|glycemic|gi|ae\s|edi|edhi|manchi|cheppandi|difference)\b/i.test(
      lower
    ) ||
    /(మంచి|షుగర్|ఆరోగ్యం|ఏది|తేడా|ఎలా|ఎందుకు|ఎప్పుడు|తగ్గి)/.test(lower)
  ) {
    return false;
  }
  const wordCount = lower.split(/\s+/).filter(Boolean).length;
  if (wordCount <= 4 && /(rate|rates|price|catalog|list|menu|variet|entha|cost|రేట్|ధర|బియ్యం)/i.test(lower)) {
    return true;
  }
  return /\b(show|send|give|share|today'?s?|all)\s+(me\s+)?(the\s+)?(rice\s+)?(rate|rates|price|prices|price\s*list|catalog|menu)\b/i.test(
    lower
  );
}

function shortOrderButtonLabel(product: Product): string {
  const clean = product.name
    .replace(/\s*\(Old\)/i, '')
    .replace(/\s*Premium/i, '')
    .replace(/\s*Everyday/i, '')
    .replace(/Single Polish\s*/i, '')
    .replace(/Telangana\s*/i, '')
    .trim();
  return `Order ${clean}`.slice(0, 20);
}

const CART_EXPIRY_MS = 2 * 60 * 60 * 1000; // 2 hours
const MAX_AI_CALLS_PER_HOUR = 20;
const aiRateWindow = new Map<string, number[]>();

function samePhoneDigits(a?: string | null, b?: string | null): boolean {
  if (!a || !b) return false;
  return a.replace(/[^\d]/g, '') === b.replace(/[^\d]/g, '');
}

function allowAiCall(phone: string): boolean {
  const now = Date.now();
  const recent = (aiRateWindow.get(phone) || []).filter((ts) => now - ts < 60 * 60 * 1000);
  if (recent.length >= MAX_AI_CALLS_PER_HOUR) {
    aiRateWindow.set(phone, recent);
    return false;
  }
  recent.push(now);
  aiRateWindow.set(phone, recent);
  return true;
}

function stampDraft(draft: ConversationDraft): ConversationDraft {
  return { ...draft, lastUpdatedAt: new Date().toISOString() };
}

function isDraftExpired(draft: ConversationDraft): boolean {
  if (!draft.items?.length && !draft.pendingProductId) return false;
  if (!draft.lastUpdatedAt) return false;
  const ageMs = Date.now() - Date.parse(draft.lastUpdatedAt);
  return Number.isFinite(ageMs) && ageMs > CART_EXPIRY_MS;
}

function homeButtons(hasPreviousOrder: boolean, lang: 'en' | 'te'): InteractiveButton[] {
  if (lang === 'te') {
    return [
      { id: 'cmd_catalog', title: 'బియ్యం రేట్లు' },
      hasPreviousOrder
        ? { id: 'cmd_reorder', title: 'మళ్ళీ ఆర్డర్' }
        : { id: 'cmd_my_orders', title: 'నా ఆర్డర్లు' },
      hasPreviousOrder
        ? { id: 'cmd_my_orders', title: 'నా ఆర్డర్లు' }
        : { id: 'cmd_owner', title: 'ఓనర్ సహాయం' },
    ];
  }
  return [
    { id: 'cmd_catalog', title: 'Rice Rates' },
    hasPreviousOrder
      ? { id: 'cmd_reorder', title: 'Order Again' }
      : { id: 'cmd_my_orders', title: 'My Orders' },
    hasPreviousOrder
      ? { id: 'cmd_my_orders', title: 'My Orders' }
      : { id: 'cmd_owner', title: 'Talk to Owner' },
  ];
}

function qtyButtons(lang: 'en' | 'te'): InteractiveButton[] {
  if (lang === 'te') {
    return [
      { id: 'qty_1', title: '1 బస్తా' },
      { id: 'qty_2', title: '2 బస్తాలు' },
      { id: 'qty_5', title: '5 బస్తాలు' },
    ];
  }
  return [
    { id: 'qty_1', title: '1 Bag' },
    { id: 'qty_2', title: '2 Bags' },
    { id: 'qty_5', title: '5+ Wholesale' },
  ];
}

function buttonsForDraftStage(draft: ConversationDraft): InteractiveButton[] {
  const lang = draft.lang || 'en';
  if (draft.items && draft.items.length > 0) {
    if (!draft.deliveryArea && !draft.deliveryLat) {
      return [
        { id: 'cmd_change_qty', title: 'Change Qty' },
        { id: 'cancel_draft', title: 'Cancel' },
      ];
    }
    if (!draft.paymentMethod) {
      return [
        { id: 'pay_upi', title: 'UPI / Online' },
        { id: 'pay_cod', title: 'Cash on Delivery' },
        { id: 'cancel_draft', title: 'Cancel' },
      ];
    }
    return [
      { id: 'confirm_order', title: 'Confirm Order' },
      { id: 'cmd_change_qty', title: 'Change Qty' },
      { id: 'cancel_draft', title: 'Cancel' },
    ];
  }
  if (draft.pendingProductId) {
    return qtyButtons(lang);
  }
  return homeButtons(false, lang);
}

function buttonsForGeminiReply(
  replyText: string,
  products: Product[],
  draft: ConversationDraft
): InteractiveButton[] {
  if (draft.items && draft.items.length > 0) {
    return buttonsForDraftStage(draft);
  }
  const recommended = matchProductInText(replyText, products);
  if (recommended) {
    return [
      { id: `pick_${recommended.id}`, title: shortOrderButtonLabel(recommended) },
      { id: 'cmd_catalog', title: draft.lang === 'te' ? 'బియ్యం రేట్లు' : 'Rice Rates' },
      { id: 'cmd_my_orders', title: draft.lang === 'te' ? 'నా ఆర్డర్లు' : 'My Orders' },
    ];
  }
  return homeButtons(false, draft.lang || 'en');
}

function getWelcomeBannerUrl(): string {
  return `${appConfig.appUrl}/images/welcome-banner.jpg`;
}

function isVagueLocation(text: string): boolean {
  const cleaned = text.toLowerCase().replace(/[^a-z\s]/g, '').trim();
  return /^(hyd|hyderabad|hyderbad|sec|secunderabad|telangana|ts|tg|india|home|here|near|shop|delivery|my home|my house)$/.test(
    cleaned
  );
}

function getProductImageUrl(product: Product): string {
  const name = `${product.sku} ${product.name}`.toLowerCase();
  if (name.includes('basmati') || name.includes('bas-')) {
    return `${appConfig.appUrl}/images/basmati.jpg`;
  }
  if (name.includes('hmt') || name.includes('kolam')) {
    return `${appConfig.appUrl}/images/hmt-kolam.jpg`;
  }
  if (name.includes('boiled') || name.includes('bld-')) {
    return `${appConfig.appUrl}/images/boiled-rice.jpg`;
  }
  if (name.includes('brown') || name.includes('brn-')) {
    return `${appConfig.appUrl}/images/brown-rice.jpg`;
  }
  return `${appConfig.appUrl}/images/sona-masoori.jpg`;
}

function isTelugu(draft: ConversationDraft): boolean {
  return draft.lang === 'te';
}

function welcomeButtons(hasPreviousOrder: boolean, lang: 'en' | 'te'): InteractiveButton[] {
  return homeButtons(hasPreviousOrder, lang);
}

async function sendAndStoreReply(params: {
  tenant: Tenant;
  toPhone: string;
  content: string;
  buttons?: InteractiveButton[];
  listMenu?: InteractiveListMenu;
  requestLocation?: boolean;
  header?: string;
  headerImageUrl?: string;
  footer?: string;
  engine: 'gemini' | 'openrouter' | 'local-engine' | 'system';
  sourceChannel: 'whatsapp' | 'simulator';
}): Promise<ChatMessage> {
  const messageType = params.listMenu || params.buttons || params.requestLocation ? 'interactive' : 'text';
  const saved = await repo.addMessage(params.tenant.id, {
    phone: params.toPhone,
    role: 'agent',
    direction: 'outbound',
    content: params.content,
    messageType,
    meta: {
      engine: params.engine,
      ...(params.buttons ? { buttons: params.buttons } : {}),
      ...(params.listMenu ? { listMenu: params.listMenu } : {}),
      ...(params.requestLocation ? { requestLocation: true } : {}),
      ...(params.header ? { header: params.header } : {}),
      ...(params.headerImageUrl ? { headerImageUrl: params.headerImageUrl } : {}),
      ...(params.footer ? { footer: params.footer } : {}),
    },
  });

  if (params.sourceChannel === 'whatsapp') {
    await sendWhatsAppCloudMessage({
      to: params.toPhone,
      body: params.content,
      buttons: params.buttons,
      listMenu: params.listMenu,
      requestLocation: params.requestLocation,
      header: params.header,
      headerImageUrl: params.headerImageUrl,
      footer: params.footer,
    });
  }
  return saved;
}

async function advanceCartReply(params: {
  tenant: Tenant;
  products: Product[];
  phone: string;
  draft: ConversationDraft;
  prefix?: string;
  engine: 'gemini' | 'openrouter' | 'local-engine' | 'system';
  sourceChannel: 'whatsapp' | 'simulator';
}): Promise<{ reply: ChatMessage; draft: ConversationDraft }> {
  const { tenant, products, phone, sourceChannel } = params;
  const next = { ...params.draft };
  const block = formatCartBlock(tenant, products, next);
  const prefix = params.prefix ? `${params.prefix}\n\n` : '';

  if (!next.deliveryArea && !next.deliveryLat) {
    next.stage = 'awaiting_area';
    await repo.setDraft(tenant.id, phone, stampDraft(next));
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: phone,
      content: `${prefix}${block}\n\nTap *Send location* below to drop your exact GPS pin (opens Google Maps for our driver) — or type your full area & landmark.`,
      requestLocation: true,
      engine: params.engine,
      sourceChannel,
    });
    return { reply, draft: next };
  }

  if (!next.paymentMethod) {
    next.stage = 'awaiting_payment';
    await repo.setDraft(tenant.id, phone, stampDraft(next));
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: phone,
      content: `${prefix}${block}\n\nChoose payment method:`,
      buttons: buttonsForDraftStage(next),
      engine: params.engine,
      sourceChannel,
    });
    return { reply, draft: next };
  }

  next.stage = 'awaiting_confirm';
  next.awaitingConfirmation = true;
  await repo.setDraft(tenant.id, phone, stampDraft(next));
  const reply = await sendAndStoreReply({
    tenant,
    toPhone: phone,
    content: `${prefix}${block}\n\nConfirm to send this order for owner approval?`,
    footer: 'PDF Bill + UPI QR after approval',
    buttons: buttonsForDraftStage(next),
    engine: params.engine,
    sourceChannel,
  });
  return { reply, draft: next };
}

async function handleOwnerMessage(
  tenant: Tenant,
  input: InboundMessageInput
): Promise<InboundProcessResult> {
  const started = Date.now();
  const text = (input.voiceTranscript || input.text || '').trim();
  const lower = text.toLowerCase();
  const driverAlerts: ChatMessage[] = [];

  await repo.addMessage(tenant.id, {
    phone: tenant.ownerPhone,
    role: 'owner',
    direction: 'inbound',
    content: input.buttonId ? text || input.buttonId : text,
    messageType: input.voiceTranscript ? 'voice' : input.buttonId ? 'interactive' : 'text',
    meta: input.voiceTranscript
      ? { transcribedFromVoice: true, voiceDurationSec: input.voiceDurationSec || 4 }
      : null,
  });

  if (input.buttonId) {
    if (input.buttonId.startsWith('approve_')) {
      const orderId = input.buttonId.replace('approve_', '');
      const res = await approveOrderWorkflow({ tenant, orderId });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [res.ownerMessage],
        ownerAlerts: [],
        driverAlerts: [],
        order: res.order,
      };
    }
    if (input.buttonId.startsWith('reject_')) {
      const orderId = input.buttonId.replace('reject_', '');
      const res = await rejectOrderWorkflow({ tenant, orderId });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [res.ownerMessage],
        ownerAlerts: [],
        driverAlerts: [],
        order: res.order,
      };
    }
    if (input.buttonId.startsWith('dispatch_')) {
      const orderId = input.buttonId.replace('dispatch_', '');
      const res = await dispatchOrderWorkflow({ tenant, orderId });
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: `🚚 *#${res.order.orderNumber}* marked Out for Delivery!${res.driverMessage ? ` Alert sent to ${tenant.driverName || 'driver'}.` : ''}`,
        engine: 'system',
        sourceChannel: input.sourceChannel,
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [msg],
        ownerAlerts: [],
        driverAlerts: res.driverMessage ? [res.driverMessage] : [],
        order: res.order,
      };
    }
    if (input.buttonId.startsWith('paid_')) {
      const orderId = input.buttonId.replace('paid_', '');
      const ord = await markPaidWorkflow(tenant, orderId);
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: `✅ *#${ord.orderNumber}* marked *PAID* (₹${ord.totalAmount.toLocaleString('en-IN')}). Customer notified.`,
        engine: 'system',
        sourceChannel: input.sourceChannel,
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [msg],
        ownerAlerts: [],
        driverAlerts: [],
        order: ord,
      };
    }
  }

  const [products, orders] = await Promise.all([
    repo.listProducts(tenant.id),
    repo.listOrders(tenant.id),
  ]);

  if (lower.includes('stock')) {
    const product = matchProductInText(text, products);
    const numMatch = text.replace(/\b(10|25|50)\s*kg\b/gi, '').match(/\b(\d{1,4})\b/);
    if (product && numMatch && !lower.includes('low')) {
      const newStock = Number(numMatch[1]);
      await repo.updateProduct(tenant.id, product.id, { stockQty: newStock });
      await repo.addEvent(
        tenant.id,
        'stock_updated',
        `Stock updated: ${product.name} (${product.unitLabel}) → ${newStock} bags`,
        { productId: product.id, stockQty: newStock }
      );
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: `✅ Stock updated for *${product.name} (${product.unitLabel})*: *${newStock} bags*.`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
    }
    const low = products.filter((p) => p.stockQty <= tenant.lowStockLimit);
    const content =
      low.length > 0
        ? `⚠️ *Low Stock Alert* (≤ ${tenant.lowStockLimit} bags):\n` +
          low.map((p) => `• *${p.name}* (${p.unitLabel}): ${p.stockQty} left`).join('\n')
        : '✅ All rice varieties are well stocked!';
    const msg = await sendAndStoreReply({
      tenant,
      toPhone: tenant.ownerPhone,
      content,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
  }

  const priceMatch = text.replace(/\b(10|25|50)\s*kg\b/gi, '').match(/\b(\d{3,5})\b/);
  const matchedProduct = matchProductInText(text, products);
  if (matchedProduct && priceMatch) {
    const newRetail = Number(priceMatch[1]);
    const isWholesaleOnly = lower.includes('wholesale');
    const patch = isWholesaleOnly
      ? { wholesalePrice: newRetail }
      : {
          retailPrice: newRetail,
          wholesalePrice: Math.max(100, newRetail - Math.round(newRetail * 0.05)),
        };
    const updated = await repo.updateProduct(tenant.id, matchedProduct.id, patch);
    await repo.addEvent(
      tenant.id,
      'price_updated',
      `Rate updated: ${matchedProduct.name} (${matchedProduct.unitLabel}) → ₹${updated?.retailPrice} retail / ₹${updated?.wholesalePrice} wholesale`,
      { productId: matchedProduct.id }
    );
    const msg = await sendAndStoreReply({
      tenant,
      toPhone: tenant.ownerPhone,
      content: `✅ Daily rate updated!\n*${matchedProduct.name}* (${matchedProduct.unitLabel})\nRetail: *₹${updated?.retailPrice}*  |  Wholesale: *₹${updated?.wholesalePrice}*`,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
  }

  if (/(today|summary|orders|pending|payment|report|hisab|entha|list)/i.test(lower)) {
    const msg = await sendAndStoreReply({
      tenant,
      toPhone: tenant.ownerPhone,
      content: buildOwnerSummaryText(tenant, orders, products),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
  }

  const help = await sendAndStoreReply({
    tenant,
    toPhone: tenant.ownerPhone,
    content: [
      `Hi ${tenant.ownerName}! Try any owner command:`,
      '• Sona Masoori 25kg 1490 chey',
      '• Basmati stock 50',
      '• today orders',
      '• low stock',
    ].join('\n'),
    engine: 'local-engine',
    sourceChannel: input.sourceChannel,
  });
  return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [help], ownerAlerts: [], driverAlerts };
}

function getCatalogPosterPath(tenantId: string, products: Product[]): string {
  // Deterministic version from live catalog state so unchanged rates reuse CDN cache.
  const sig = products
    .filter((p) => p.isActive)
    .map((p) => `${p.id}:${p.retailPrice}:${p.wholesalePrice}:${p.stockQty}`)
    .join('|');
  let hash = 2166136261;
  for (let i = 0; i < sig.length; i += 1) {
    hash ^= sig.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const v = (hash >>> 0).toString(36);
  return `/api/catalog-poster?tenantId=${encodeURIComponent(tenantId)}&v=${v}`;
}

async function runOpenRouterCustomerFallback(
  tenant: Tenant,
  products: Product[],
  customerName: string,
  history: ChatMessage[],
  draft: ConversationDraft,
  text: string
): Promise<string | null> {
  if (!isOpenRouterConfigured()) return null;
  const catalogSummary = products
    .filter((p) => p.isActive)
    .map(
      (p) =>
        `${p.name} (${p.unitLabel}): Retail Rs.${p.retailPrice}, Wholesale (${p.wholesaleMinQty}+) Rs.${p.wholesalePrice}, Stock ${p.stockQty}`
    )
    .join('\n');

  const recentMsgs = history
    .slice(-6)
    .map((m) => ({
      role: m.direction === 'inbound' ? ('user' as const) : ('assistant' as const),
      content: m.content.slice(0, 400),
    }));

  const systemPrompt = [
    `You are the WhatsApp sales assistant for ${tenant.name} in ${tenant.city}.`,
    `Reply warmly and concisely (under 4 short lines) in Telugu/Tenglish or English matching the customer.`,
    `Never show internal IDs like prod_sm25. Free delivery on ${tenant.freeDeliveryMinBags}+ bags.`,
    `Current cart draft: ${JSON.stringify({ items: draft.items || [], area: draft.deliveryArea || null, payment: draft.paymentMethod || null })}.`,
    `Live rice catalog:\n${catalogSummary}`,
  ].join('\n');

  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${appConfig.openrouterApiKey}`,
        'Content-Type': 'application/json',
        'HTTP-Referer': appConfig.appUrl,
        'X-Title': 'KaryaFlow WhatsApp Agent',
      },
      body: JSON.stringify({
        model: appConfig.openrouterModel,
        max_tokens: 220,
        messages: [
          { role: 'system', content: systemPrompt },
          ...recentMsgs,
          { role: 'user', content: `Customer ${customerName}: ${text}` },
        ],
      }),
    });
    if (!res.ok) {
      console.warn('[KaryaFlow] OpenRouter HTTP error:', res.status);
      return null;
    }
    const data = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const reply = data.choices?.[0]?.message?.content?.trim();
    if (!reply) return null;
    return reply.replace(/\bprod_[a-z0-9_]+\b/gi, '').trim();
  } catch (err) {
    console.warn('[KaryaFlow] OpenRouter fallback error:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function runGeminiCustomerAgent(
  tenant: Tenant,
  products: Product[],
  customerPhone: string,
  customerName: string | undefined,
  history: ChatMessage[],
  draft: ConversationDraft,
  text: string,
  input: InboundMessageInput
): Promise<{ replyText: string; order?: InboundProcessResult['order']; ownerAlerts: ChatMessage[]; draft: ConversationDraft } | null> {
  if (!isGeminiConfigured()) return null;

  try {
    const customer = await repo.findOrCreateCustomer(tenant.id, {
      phone: customerPhone,
      name: customerName,
    });
    const ownerAlerts: ChatMessage[] = [];
    let createdOrder: InboundProcessResult['order'];
    let latestDraft: ConversationDraft = { ...draft };

    const recentTranscript = history
      .slice(-10)
      .map((m) => `${m.direction === 'inbound' ? 'Customer' : 'Assistant'}: ${m.content.replace(/\n+/g, ' ')}`)
      .join('\n');

    const google = createGoogle({ apiKey: appConfig.geminiApiKey });
    const agent = new ToolLoopAgent({
      model: google(appConfig.geminiModel),
      stopWhen: isStepCount(3),
      providerOptions: {
        google: { thinkingConfig: { thinkingBudget: 0 } },
      },
      instructions: `You are the friendly WhatsApp sales assistant for ${tenant.name} (${tenant.city}).
STRICT RULES:
1. NEVER mention internal IDs like "prod_sm25", "SKU", "draft", or JSON. Use real rice names only.
2. Keep replies SHORT & crisp (2–4 short lines max, friendly natural Telugu/Tenglish/Hindi/English mirroring the customer).
3. REMEMBER the conversation history and current cart below — never ask for something the customer already told you!
4. Free delivery at ${tenant.freeDeliveryMinBags}+ bags (default ₹${tenant.defaultDeliveryFee} fee below).
5. Always guide to the single next missing step (variety → qty → area → payment mode → confirm).
6. For health/diet questions (e.g., sugar/diabetes, weight loss, elders), recommend the best matching rice from our catalog (usually Single Polish Brown Rice for lower GI) WITH its exact live retail & wholesale price, and add a short friendly note to follow doctor's advice.
7. Stay STRICTLY on rice mill business topics (varieties, prices, stock, orders, delivery, payments). For unrelated off-topic chat (jokes, cricket, coding, politics), politely reply in 1 line that you only help with ${tenant.name} orders and rates.

Catalog:
${products
  .filter((p) => p.isActive)
  .map(
    (p) =>
      `- ${p.name} (${p.unitLabel}) [internal_id=${p.id}]: Retail ₹${p.retailPrice}, Wholesale(${p.wholesaleMinQty}+) ₹${p.wholesalePrice}, Stock ${p.stockQty}`
  )
  .join('\n')}

Current cart state: ${JSON.stringify(latestDraft)}
Recent chat history:
${recentTranscript || '(start of conversation)'}`,
      tools: {
        save_order_draft: tool({
          description: 'Save/update cart items, deliveryArea, or paymentMethod (use internal_id internally only)',
          inputSchema: z.object({
            items: z
              .array(z.object({ productId: z.string(), qty: z.number().int().positive() }))
              .optional(),
            deliveryArea: z.string().optional(),
            paymentMethod: z.enum(['upi', 'cod']).optional(),
          }),
          execute: async (args) => {
            const cur = await repo.getDraft(tenant.id, customerPhone);
            latestDraft = {
              ...cur,
              ...(args.items ? { items: args.items } : {}),
              ...(args.deliveryArea ? { deliveryArea: args.deliveryArea } : {}),
              ...(args.paymentMethod ? { paymentMethod: args.paymentMethod } : {}),
              awaitingConfirmation: true,
            };
            await repo.setDraft(tenant.id, customerPhone, latestDraft);
            return calculateQuote(tenant, products, latestDraft.items || []);
          },
        }),
        submit_order: tool({
          description: 'Submit the confirmed order for owner approval',
          inputSchema: z.object({
            paymentMethod: z.enum(['upi', 'cod']).optional(),
          }),
          execute: async ({ paymentMethod }) => {
            const cur = await repo.getDraft(tenant.id, customerPhone);
            if (!cur.items || cur.items.length === 0) return { error: 'Cart is empty' };
            const res = await submitOrderAndAlertOwner({
              tenant,
              customer,
              items: cur.items,
              paymentMethod: cur.paymentMethod || paymentMethod || 'upi',
              deliveryArea: cur.deliveryArea,
              deliveryAddress: cur.deliveryAddress,
              deliveryLat: cur.deliveryLat,
              deliveryLng: cur.deliveryLng,
              sourceChannel: input.sourceChannel,
            });
            createdOrder = res.order;
            ownerAlerts.push(res.ownerAlert);
            latestDraft = {};
            await repo.setDraft(tenant.id, customerPhone, {});
            return { orderNumber: res.order.orderNumber, totalAmount: res.order.totalAmount };
          },
        }),
      },
    });

    const promptText = input.voiceTranscript
      ? `[Customer voice note]: ${input.voiceTranscript}`
      : text;

    const result = await agent.generate({ prompt: promptText });
    const cleaned = result.text.replace(/\bprod_[a-z0-9_]+\b/gi, 'rice').trim();
    return { replyText: cleaned, order: createdOrder, ownerAlerts, draft: latestDraft };
  } catch (err) {
    console.warn('[KaryaFlow] Gemini fallback:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function transcribeVoiceNoteWithGemini(
  audioBase64: string,
  mimeType: string
): Promise<string | null> {
  if (!isGeminiConfigured() || !audioBase64) return null;
  try {
    const cleanMime = (mimeType || 'audio/ogg').split(';')[0].trim();
    const res = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${appConfig.geminiModel}:generateContent?key=${encodeURIComponent(appConfig.geminiApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              parts: [
                {
                  inline_data: {
                    mime_type: cleanMime,
                    data: audioBase64,
                  },
                },
                {
                  text: 'Transcribe this customer WhatsApp voice note accurately (may be Telugu, Tenglish, Hindi, or English about ordering rice bags in Hyderabad). Return ONLY the short transcription text, nothing else.',
                },
              ],
            },
          ],
          generationConfig: {
            thinkingConfig: { thinkingBudget: 0 },
            temperature: 0,
          },
        }),
      }
    );
    if (!res.ok) {
      console.warn('[KaryaFlow] Voice transcription HTTP error:', res.status);
      return null;
    }
    const data = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const transcript = data.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
    return transcript || null;
  } catch (err) {
    console.warn('[KaryaFlow] Voice transcription failed:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function processInboundMessage(
  input: InboundMessageInput
): Promise<InboundProcessResult> {
  const started = Date.now();
  const tenant = await repo.getTenant(input.tenantId);
  if (!tenant) throw new Error(`Tenant not found: ${input.tenantId}`);

  if (samePhoneDigits(input.fromPhone, tenant.ownerPhone)) {
    return handleOwnerMessage(tenant, input);
  }

  if (tenant.driverPhone && samePhoneDigits(input.fromPhone, tenant.driverPhone)) {
    const driverStarted = Date.now();
    const dText = (input.text || '').trim();
    await repo.addMessage(tenant.id, {
      phone: tenant.driverPhone,
      role: 'driver',
      direction: 'inbound',
      content: input.buttonId ? dText || input.buttonId : dText,
      messageType: input.buttonId ? 'interactive' : 'text',
    });
    if (input.buttonId?.startsWith('delivered_')) {
      const orderId = input.buttonId.replace('delivered_', '');
      const delivered = await markDeliveredWorkflow(tenant, orderId);
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: tenant.driverPhone,
        content: `✅ Marked *#${delivered.orderNumber}* as delivered! Customer & ${tenant.ownerName} notified.`,
        engine: 'system',
        sourceChannel: input.sourceChannel,
      });
      return {
        latencyMs: Date.now() - driverStarted,
        engine: 'local-engine',
        replies: [reply],
        ownerAlerts: [],
        driverAlerts: [],
        order: delivered,
      };
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: tenant.driverPhone,
      content: '🚚 Driver mode active. Tap *Delivered* on any dispatch card once bags are handed over.',
      engine: 'system',
      sourceChannel: input.sourceChannel,
    });
    return {
      latencyMs: Date.now() - driverStarted,
      engine: 'local-engine',
      replies: [reply],
      ownerAlerts: [],
      driverAlerts: [],
    };
  }

  const [products, customer, priorHistory] = await Promise.all([
    repo.listProducts(tenant.id),
    repo.findOrCreateCustomer(tenant.id, {
      phone: input.fromPhone,
      name: input.fromName,
      area: input.location?.label,
      lat: input.location?.lat,
      lng: input.location?.lng,
    }),
    repo.listMessages(tenant.id, input.fromPhone),
  ]);

  let resolvedVoiceTranscript = input.voiceTranscript;
  if (!resolvedVoiceTranscript && input.audioBase64 && input.messageType === 'voice') {
    const transcribed = await transcribeVoiceNoteWithGemini(
      input.audioBase64,
      input.audioMimeType || 'audio/ogg'
    );
    if (transcribed) {
      resolvedVoiceTranscript = transcribed;
      console.log('[KaryaFlow] Voice transcribed cleanly');
    }
  }

  const rawText = (resolvedVoiceTranscript || input.text || '').trim();
  const lower = normalizeTypoText(rawText);

  // Store inbound customer message immediately (persisted in Supabase!)
  await repo.addMessage(tenant.id, {
    phone: customer.phone,
    role: 'customer',
    direction: 'inbound',
    content:
      input.messageType === 'location' && input.location
        ? `📍 ${input.location.label || `${input.location.lat.toFixed(4)}, ${input.location.lng.toFixed(4)}`}`
        : rawText || input.buttonId || '',
    messageType:
      input.messageType || (resolvedVoiceTranscript ? 'voice' : input.buttonId ? 'interactive' : 'text'),
    meta: {
      ...(resolvedVoiceTranscript
        ? { transcribedFromVoice: true, voiceDurationSec: input.voiceDurationSec || 5 }
        : {}),
      ...(input.location ? { location: input.location } : {}),
    },
  });

  let draft = await repo.getDraft(tenant.id, customer.phone);
  // Auto-expire unfinished carts after 2 hours so stale orders never stick around
  if (isDraftExpired(draft)) {
    draft = draft.lang ? { lang: draft.lang } : {};
    await repo.setDraft(tenant.id, customer.phone, draft);
  }

  // ── 0. Handle stickers / images politely ──────────────────────────────────
  if (rawText === '[sticker]' || rawText === '[image]') {
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: 'Thanks! Tap a button below or type the rice variety & bag count (e.g. *2 bags Sona Masoori 25kg*).',
      buttons: buttonsForDraftStage(draft),
      engine: 'system',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // ── 1. Location pin drop ──────────────────────────────────────────────────
  if (input.messageType === 'location' && input.location) {
    draft = {
      ...draft,
      deliveryArea: input.location.label || draft.deliveryArea || 'Hyderabad',
      deliveryAddress: input.location.label || 'Shared WhatsApp pin',
      deliveryLat: input.location.lat,
      deliveryLng: input.location.lng,
    };
    if (draft.items && draft.items.length > 0) {
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `📍 Pin saved: *${draft.deliveryArea}*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: `📍 Delivery location saved: *${draft.deliveryArea}*.\n\nTap *Rice Rates* below to pick your bags!`,
      buttons: homeButtons(false, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // ── 2. Interactive button & list-menu handlers (instant, zero ambiguity!) ─
  if (input.buttonId === 'cancel_draft' || /^(cancel|reset|stop|vaddu)\b/i.test(lower)) {
    await repo.setDraft(tenant.id, customer.phone, {});
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => o.customerPhone === customer.phone);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: 'Order cleared. Tap *Rice Rates* anytime to start a fresh order!',
      buttons: homeButtons(hasPrev, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Dedicated clearly-labeled Language Chooser (not jammed into welcome buttons!)
  if (/^\s*(language|lang|choose language|change language|భాష)\s*$/i.test(lower)) {
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      header: 'Choose Language',
      content: 'Please choose your preferred language:\nదయచేసి మీ భాషను ఎంచుకోండి:',
      buttons: [
        { id: 'lang_en', title: 'English' },
        { id: 'lang_te', title: 'తెలుగు' },
      ],
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'lang_te' || input.buttonId === 'lang_en' || /^\s*(telugu|తెలుగు)\s*$/i.test(lower)) {
    const nextLang: 'en' | 'te' =
      input.buttonId === 'lang_en' ? 'en' : 'te';
    draft = { ...draft, lang: nextLang };
    await repo.setDraft(tenant.id, customer.phone, draft);
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => o.customerPhone === customer.phone);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getWelcomeBannerUrl(),
      header: tenant.name,
      content:
        nextLang === 'te'
          ? `నమస్కారం! 🙏 *${tenant.name}*\nతాజాగా మిల్లింగ్ చేసిన బియ్యం ${tenant.city} అంతటా డెలివరీ.\n\n*${tenant.freeDeliveryMinBags}+ బస్తాలకు ఫ్రీ డెలివరీ!* కింది బటన్ నొక్కండి:`
          : `Language switched to *English*! 🌾\nFresh milled rice delivered across ${tenant.city}.\n\nTap below to browse rates or reorder:`,
      footer:
        nextLang === 'te'
          ? `${tenant.freeDeliveryMinBags}+ బస్తాలకు ఫ్రీ డెలివరీ`
          : `Free delivery on ${tenant.freeDeliveryMinBags}+ bags`,
      buttons: welcomeButtons(hasPrev, nextLang),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'cmd_reorder') {
    const allOrders = await repo.listOrders(tenant.id);
    const lastOrder = allOrders.find((o) => o.customerPhone === customer.phone);
    if (lastOrder && lastOrder.items.length > 0) {
      draft = {
        ...draft,
        items: lastOrder.items.map((i) => ({ productId: i.productId, qty: i.qty })),
        deliveryArea: lastOrder.deliveryArea || draft.deliveryArea,
        deliveryLat: lastOrder.deliveryLat ?? draft.deliveryLat,
        deliveryLng: lastOrder.deliveryLng ?? draft.deliveryLng,
        paymentMethod: lastOrder.paymentMethod,
      };
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: isTelugu(draft)
          ? `🔁 గత ఆర్డర్ *#${lastOrder.orderNumber}* లోడ్ చేసాము!`
          : `🔁 Reloaded your last order *#${lastOrder.orderNumber}*!`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId === 'cmd_catalog') {
    const posterPath = getCatalogPosterPath(tenant.id, products);
    const posterUrl = `${appConfig.appUrl}${posterPath}`;
    const posterMsg = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: `🌾 *${tenant.name} — Today's Live Rice Rates*\nFree delivery on *${tenant.freeDeliveryMinBags}+ bags* in ${tenant.city}.`,
      messageType: 'interactive',
      meta: { engine: 'system', imageUrl: posterPath, header: `${tenant.name} Rate Card` },
    });
    if (input.sourceChannel === 'whatsapp') {
      await sendWhatsAppCloudMessage({
        to: customer.phone,
        imageUrl: posterUrl,
        body: posterMsg.content,
      });
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      header: 'Order from Menu',
      content: isTelugu(draft)
        ? 'కింది *Choose Rice* బటన్ నొక్కి మీకు కావాల్సిన బియ్యం ఎంచుకోండి:'
        : 'Tap *Choose Rice* below to select your variety & quantity:',
      footer: 'Live prices updated from mill',
      listMenu: buildCatalogListMenu(products),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [posterMsg, reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Human handover ("Talk to Owner" button or call/complaint/discount request)
  if (
    input.buttonId === 'cmd_owner' ||
    /(talk to owner|call me|owner phone|owner number|complaint|issue|manager|speak to|మాట్లాడాలి|కాల్ చేయండి)/i.test(
      lower
    )
  ) {
    const ownerNotice = `📞 *Customer callback requested*\n${customer.name} (${customer.phone})${rawText && input.buttonId !== 'cmd_owner' ? `\nMessage: "${rawText.slice(0, 120)}"` : ''}`;
    const ownerAlert = await repo.addMessage(tenant.id, {
      phone: tenant.ownerPhone,
      role: 'agent',
      direction: 'outbound',
      content: ownerNotice,
      messageType: 'text',
      meta: { engine: 'system' },
    });
    if (input.sourceChannel === 'whatsapp') {
      await sendWhatsAppCloudMessage({ to: tenant.ownerPhone, body: ownerNotice });
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? `🙏 ${tenant.ownerName} గారికి తెలియజేశాము — త్వరలో కాల్ చేస్తారు.\nనేరుగా కాల్ చేయాలంటే: *${tenant.ownerPhone}*`
        : `🙏 Notified *${tenant.ownerName}* — they'll reach out shortly.\nOr call directly: *${tenant.ownerPhone}*`,
      buttons: homeButtons(false, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [ownerAlert], driverAlerts: [] };
  }

  // Order status check ("My Orders" button OR "na order ekkada?" / "where is my order?")
  if (
    input.buttonId === 'cmd_my_orders' ||
    /(where is my order|my order status|order ekkada|delivery eppudu|track order|track my|ఎక్కడ|ఆర్డర్ స్టేటస్)/i.test(
      lower
    )
  ) {
    const allOrders = await repo.listOrders(tenant.id);
    const mine = allOrders.filter((o) => o.customerPhone === customer.phone).slice(0, 3);
    const content =
      mine.length > 0
        ? `📦 *Your Recent Orders*\n\n` +
          mine
            .map((o) => {
              const driverLine =
                o.status === 'out_for_delivery' && tenant.driverPhone
                  ? `\n  🚚 Driver: ${tenant.driverName || 'Tempo'} · ${tenant.driverPhone}`
                  : '';
              return `• *#${o.orderNumber}* — ₹${o.totalAmount.toLocaleString('en-IN')}\n  Status: *${o.status.replace(/_/g, ' ').toUpperCase()}* · ${o.paymentMethod.toUpperCase()} (${o.paymentStatus})${driverLine}`;
            })
            .join('\n\n')
        : 'You have no orders yet. Tap *Rice Rates* to place your first order!';
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content,
      buttons: homeButtons(mine.length > 0, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'cmd_change_qty') {
    const firstId = draft.items?.[0]?.productId || draft.pendingProductId;
    const p = products.find((x) => x.id === firstId) || products[0];
    draft = { ...draft, pendingProductId: p.id, stage: 'awaiting_qty' };
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: `How many bags of *${p.name} (${p.unitLabel})*?\nRetail ₹${p.retailPrice} · Wholesale (${p.wholesaleMinQty}+): ₹${p.wholesalePrice}`,
      buttons: qtyButtons(draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId?.startsWith('pick_')) {
    const pid = input.buttonId.replace('pick_', '');
    const p = products.find((x) => x.id === pid);
    if (p) {
      // Honor previously stated quantity (e.g. "2 bags kavali" -> tapped Sona Masoori)
      if (draft.pendingQty && draft.pendingQty > 0) {
        const qty = draft.pendingQty;
        const nextItems = [...(draft.items || [])];
        const idx = nextItems.findIndex((i) => i.productId === p.id);
        if (idx >= 0) nextItems[idx] = { productId: p.id, qty };
        else nextItems.push({ productId: p.id, qty });
        draft = { ...draft, items: nextItems, pendingProductId: undefined, pendingQty: undefined };
        const { reply } = await advanceCartReply({
          tenant,
          products,
          phone: customer.phone,
          draft,
          prefix: `✅ Added ${qty}× *${p.name} (${p.unitLabel})*`,
          engine: 'local-engine',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
      }
      draft = { ...draft, pendingProductId: p.id, stage: 'awaiting_qty' };
      await repo.setDraft(tenant.id, customer.phone, draft);
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        headerImageUrl: getProductImageUrl(p),
        header: `${p.name} (${p.unitLabel})`,
        content: isTelugu(draft)
          ? `*${p.name}* (${p.unitLabel})\nరిటైల్ ₹${p.retailPrice.toLocaleString('en-IN')} · హోల్‌సేల్ (${p.wholesaleMinQty}+) ₹${p.wholesalePrice.toLocaleString('en-IN')}\nస్టాక్: ${p.stockQty}`
          : `*${p.name}* (${p.unitLabel})\nRetail ₹${p.retailPrice.toLocaleString('en-IN')} · Wholesale (${p.wholesaleMinQty}+) ₹${p.wholesalePrice.toLocaleString('en-IN')}\n${p.stockQty} bags in stock`,
        buttons: qtyButtons(draft.lang || 'en'),
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId?.startsWith('qty_')) {
    const qty = Number(input.buttonId.replace('qty_', '')) || 1;
    const targetId = draft.pendingProductId || draft.items?.[0]?.productId || products[0].id;
    const p = products.find((x) => x.id === targetId);
    if (p) {
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === p.id);
      if (idx >= 0) nextItems[idx] = { productId: p.id, qty };
      else nextItems.push({ productId: p.id, qty });
      draft = { ...draft, items: nextItems, pendingProductId: undefined };
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `✅ Added ${qty}× *${p.name} (${p.unitLabel})*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId === 'cmd_sample_order') {
    const sona = products.find((p) => p.sku === 'SM-OLD-25') || products[0];
    draft = {
      ...draft,
      items: [{ productId: sona.id, qty: 6 }],
      pendingProductId: undefined,
    };
    const { reply } = await advanceCartReply({
      tenant,
      products,
      phone: customer.phone,
      draft,
      prefix: `🛒 Quick wholesale pick added: 6× *${sona.name} (${sona.unitLabel})*`,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'pay_upi' || input.buttonId === 'pay_cod') {
    draft = {
      ...draft,
      paymentMethod: input.buttonId === 'pay_cod' ? 'cod' : 'upi',
    };
    if (draft.items && draft.items.length > 0) {
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (
    input.buttonId === 'confirm_order_upi' ||
    input.buttonId === 'confirm_order_cod' ||
    input.buttonId === 'confirm_order'
  ) {
    if (draft.items && draft.items.length > 0) {
      const paymentMethod: PaymentMethod =
        input.buttonId === 'confirm_order_cod'
          ? 'cod'
          : input.buttonId === 'confirm_order_upi'
            ? 'upi'
            : draft.paymentMethod || 'upi';

      const res = await submitOrderAndAlertOwner({
        tenant,
        customer,
        items: draft.items,
        paymentMethod,
        deliveryArea: draft.deliveryArea || customer.area,
        deliveryAddress: draft.deliveryAddress || customer.address,
        deliveryLat: draft.deliveryLat ?? customer.lat,
        deliveryLng: draft.deliveryLng ?? customer.lng,
        notes: resolvedVoiceTranscript ? 'Ordered via voice note' : null,
        sourceChannel: input.sourceChannel,
      });
      await repo.setDraft(tenant.id, customer.phone, {});
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [res.customerReply],
        ownerAlerts: [res.ownerAlert],
        driverAlerts: [],
        order: res.order,
      };
    }
  }

  // ── 3. Deterministic State-Machine First (NEVER loses cart or asks prod_sm25!) ─
  const matchedProduct = matchProductInText(rawText, products);
  const explicitQty = parseExplicitQuantity(rawText);
  const detectedArea = detectHyderabadArea(rawText);
  const detectedPayment = detectPaymentMethod(rawText);

  // 3a. Payment reply ("Online" / "UPI" / "COD" / "Cash") when cart exists!
  if (detectedPayment && draft.items && draft.items.length > 0) {
    draft = { ...draft, paymentMethod: detectedPayment };
    if (detectedArea) {
      draft.deliveryArea = detectedArea.label;
      draft.deliveryLat = detectedArea.lat;
      draft.deliveryLng = detectedArea.lng;
    }
    const { reply } = await advanceCartReply({
      tenant,
      products,
      phone: customer.phone,
      draft,
      prefix: `💳 Payment set to *${detectedPayment === 'upi' ? 'UPI / Online' : 'Cash on Delivery'}*`,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3b. Confirmation reply ("Yes" / "Ok" / "Confirm" / "Chey") when cart is ready!
  if (isAffirmative(rawText) && draft.items && draft.items.length > 0) {
    if (!draft.deliveryArea && !draft.deliveryLat) {
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    if (!draft.paymentMethod) {
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    const res = await submitOrderAndAlertOwner({
      tenant,
      customer,
      items: draft.items,
      paymentMethod: draft.paymentMethod,
      deliveryArea: draft.deliveryArea || customer.area,
      deliveryAddress: draft.deliveryAddress || customer.address,
      deliveryLat: draft.deliveryLat ?? customer.lat,
      deliveryLng: draft.deliveryLng ?? customer.lng,
      notes: resolvedVoiceTranscript ? 'Ordered via voice note' : null,
      sourceChannel: input.sourceChannel,
    });
    await repo.setDraft(tenant.id, customer.phone, {});
    return {
      latencyMs: Date.now() - started,
      engine: 'local-engine',
      replies: [res.customerReply],
      ownerAlerts: [res.ownerAlert],
      driverAlerts: [],
      order: res.order,
    };
  }

  // 3c. Product mentioned (handles "6 bags Sona Masoori 25kg", "Sona masoori 2tkg", "2 basmati Uppal")
  if (matchedProduct) {
    if (explicitQty) {
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === matchedProduct.id);
      if (idx >= 0) nextItems[idx] = { productId: matchedProduct.id, qty: explicitQty };
      else nextItems.push({ productId: matchedProduct.id, qty: explicitQty });
      draft = {
        ...draft,
        items: nextItems,
        pendingProductId: undefined,
        ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
        ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
      };
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `${resolvedVoiceTranscript ? `🎙️ _"${resolvedVoiceTranscript}"_\n` : ''}✅ Added ${explicitQty}× *${matchedProduct.name} (${matchedProduct.unitLabel})*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }

    // Product mentioned WITHOUT qty → ask qty with 1/2/5 Bag buttons!
    draft = {
      ...draft,
      pendingProductId: matchedProduct.id,
      stage: 'awaiting_qty',
      ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
      ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
    };
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getProductImageUrl(matchedProduct),
      header: `${matchedProduct.name} (${matchedProduct.unitLabel})`,
      content: isTelugu(draft)
        ? `*${matchedProduct.name}* (${matchedProduct.unitLabel})\nరిటైల్ ₹${matchedProduct.retailPrice.toLocaleString('en-IN')} · హోల్‌సేల్ (${matchedProduct.wholesaleMinQty}+) ₹${matchedProduct.wholesalePrice.toLocaleString('en-IN')}\nస్టాక్: ${matchedProduct.stockQty}`
        : `*${matchedProduct.name}* (${matchedProduct.unitLabel})\nRetail ₹${matchedProduct.retailPrice.toLocaleString('en-IN')} · Wholesale (${matchedProduct.wholesaleMinQty}+) ₹${matchedProduct.wholesalePrice.toLocaleString('en-IN')}\n${matchedProduct.stockQty} bags in stock`,
      buttons: qtyButtons(draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3d. Quantity reply ("Nak 2 bags kavali" or "2") when pendingProductId or single cart item exists!
  if (explicitQty && (draft.pendingProductId || draft.stage === 'awaiting_qty')) {
    const pid = draft.pendingProductId || draft.items?.[0]?.productId || products[0].id;
    const p = products.find((x) => x.id === pid);
    if (p) {
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === p.id);
      if (idx >= 0) nextItems[idx] = { productId: p.id, qty: explicitQty };
      else nextItems.push({ productId: p.id, qty: explicitQty });
      draft = {
        ...draft,
        items: nextItems,
        pendingProductId: undefined,
        ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
        ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
      };
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `✅ Added ${explicitQty}× *${p.name} (${p.unitLabel})*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  // 3e. Quantity without knowing variety yet ("2 bags kavali") -> show List Menu!
  if (explicitQty && !draft.items?.length && !draft.pendingProductId) {
    draft = { ...draft, pendingQty: explicitQty };
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      header: `Which rice for ${explicitQty} bag${explicitQty > 1 ? 's' : ''}?`,
      content: `Got it — *${explicitQty} bag${explicitQty > 1 ? 's' : ''}*! Tap *Choose Rice* below to pick your variety:`,
      listMenu: buildCatalogListMenu(products),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3f. Delivery area reply — reject vague single words like "hyd" and ask for GPS pin!
  if ((detectedArea || draft.stage === 'awaiting_area') && draft.items && draft.items.length > 0 && rawText.length >= 2 && rawText.length <= 100 && !/[?]/.test(rawText) && !/(rate|price|hi|hello|best|sugar|diabet)/i.test(lower)) {
    if (isVagueLocation(rawText)) {
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        content: `*"${rawText}"* is too broad for our driver to find! 📍\n\nTap *Send location* below to drop your exact pin on the map (or type area + landmark, e.g. _KPHB Phase 3, Near Metro_).`,
        requestLocation: true,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    draft = {
      ...draft,
      deliveryArea: detectedArea?.label || rawText,
      deliveryLat: detectedArea?.lat ?? draft.deliveryLat,
      deliveryLng: detectedArea?.lng ?? draft.deliveryLng,
    };
    const { reply } = await advanceCartReply({
      tenant,
      products,
      phone: customer.phone,
      draft,
      prefix: `📍 Delivery area saved: *${draft.deliveryArea}*`,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3g. Direct rates / catalog / menu request ONLY -> 6-photo Rate Card Poster + Interactive List Menu!
  // Advisory/health/comparison questions (e.g. "Sugar unnavallaki ae rice best, price entha?") go straight to Gemini.
  if (isDirectCatalogRequest(rawText)) {
    const posterPath = getCatalogPosterPath(tenant.id, products);
    const posterUrl = `${appConfig.appUrl}${posterPath}`;
    const posterMsg = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: formatCatalogText(tenant, products),
      messageType: 'interactive',
      meta: { engine: 'system', imageUrl: posterPath, header: `${tenant.name} Rate Card` },
    });
    if (input.sourceChannel === 'whatsapp') {
      await sendWhatsAppCloudMessage({
        to: customer.phone,
        imageUrl: posterUrl,
        body: `🌾 *${tenant.name} — Live Rice Rates*\nFree delivery on *${tenant.freeDeliveryMinBags}+ bags*.`,
      });
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      header: 'Order from Menu',
      content: isTelugu(draft)
        ? 'కింది *Choose Rice* బటన్ నొక్కి ఎంచుకోండి:'
        : 'Tap *Choose Rice* below to order directly:',
      footer: 'Live prices updated from mill',
      listMenu: buildCatalogListMenu(products),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [posterMsg, reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3h. Greeting -> Branded Image Banner + Official Business Buttons!
  if (isGreeting(rawText)) {
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => o.customerPhone === customer.phone);
    const lang = draft.lang || 'en';
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getWelcomeBannerUrl(),
      content:
        lang === 'te'
          ? `నమస్కారం! 🙏 *${tenant.name}*\nతాజా బియ్యం బస్తాలు నేరుగా మీ ఇంటి వద్దకే.`
          : `*${tenant.name}*\nFresh milled rice delivered across ${tenant.city}.`,
      footer:
        lang === 'te'
          ? `${tenant.freeDeliveryMinBags}+ బస్తాలకు ఫ్రీ · English కోసం "language"`
          : `Free delivery ${tenant.freeDeliveryMinBags}+ bags · Reply "Telugu" for తెలుగు`,
      buttons: welcomeButtons(hasPrev, lang),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 4. Free-form natural question -> Gemini 3.5 Flash Lite WITH hourly quota guard!
  if (isGeminiConfigured() && allowAiCall(customer.phone)) {
    const aiRes = await runGeminiCustomerAgent(
      tenant,
      products,
      customer.phone,
      customer.name,
      priorHistory,
      draft,
      rawText,
      input
    );
    if (aiRes) {
      const reply = aiRes.order
        ? (await repo.listMessages(tenant.id, customer.phone)).slice(-1)[0]
        : await sendAndStoreReply({
            tenant,
            toPhone: customer.phone,
            content: aiRes.replyText,
            buttons: buttonsForGeminiReply(aiRes.replyText, products, aiRes.draft),
            engine: 'gemini',
            sourceChannel: input.sourceChannel,
          });
      return {
        latencyMs: Date.now() - started,
        engine: 'gemini',
        replies: [reply],
        ownerAlerts: aiRes.ownerAlerts,
        driverAlerts: [],
        order: aiRes.order,
      };
    }
  }

  // 4b. OpenRouter automatic fallback if Gemini is unconfigured or errored/rate-limited
  if (isOpenRouterConfigured() && allowAiCall(customer.phone)) {
    const orReply = await runOpenRouterCustomerFallback(
      tenant,
      products,
      customer.name,
      priorHistory,
      draft,
      rawText
    );
    if (orReply) {
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        content: orReply,
        buttons: buttonsForGeminiReply(orReply, products, draft),
        engine: 'openrouter',
        sourceChannel: input.sourceChannel,
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'openrouter',
        replies: [reply],
        ownerAlerts: [],
        driverAlerts: [],
      };
    }
  }

  // 5. Fallback polite guided response (NEVER leaks internal IDs!)
  const reply = await sendAndStoreReply({
    tenant,
    toPhone: customer.phone,
    content: draft.items?.length
      ? `Here's your current cart:\n\n${formatCartBlock(tenant, products, draft)}\n\nTap a button below to continue:`
      : `Tap *Rice Rates* to pick a variety, or type like *"2 bags Sona Masoori 25kg Uppal"*.`,
    buttons: buttonsForDraftStage(draft),
    engine: 'local-engine',
    sourceChannel: input.sourceChannel,
  });
  return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
}
