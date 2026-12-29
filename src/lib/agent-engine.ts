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
import {
  cleanDriverLabel,
  cleanProductDisplayName,
  escapeWaText,
  formatIndianPhone,
  HYDERABAD_LOCATIONS,
  sanitizeWhatsAppMarkdown,
} from './utils';
import { reverseGeocodeArea } from './tracking';
import { signOrderToken } from './auth';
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

  const candidates = products.filter((p) => p.isActive && p.stockQty > 0);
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
    .replace(/\b(10|25|50)\s*kgs?\b/gi, '')
    .replace(/\b(?:phase|sector|plot|flat|floor|ward|gate|road|lane|block|shop|no\.?|street|pillar)\s*#?\s*\d{1,4}[a-z]?\b/gi, '')
    .replace(/\b(?:rs\.?|inr|₹)\s*\d{3,5}\b/gi, '')
    .replace(/\b\d{4,6}\b/g, ''); // ignore prices / pincodes

  const m1 = cleaned.match(/(\d+)\s*(?:bags?|bag|బాగ్స్?|బస్తాలు?|బస్తా|basta|pack|qty|kavali|kavale|pampandi)/i);
  if (m1) return Math.min(200, Math.max(1, Number(m1[1])));

  const m2 = cleaned.match(/^\s*(\d{1,3})\s*$/);
  if (m2) return Math.min(200, Math.max(1, Number(m2[1])));

  const m3 = cleaned.match(/\b([1-9]\d?)\b/);
  if (m3) return Math.min(200, Math.max(1, Number(m3[1])));

  if (/\b(oka|one|ek)\b/i.test(cleaned)) return 1;
  if (/\b(rendu|two|do)\b/i.test(cleaned)) return 2;
  if (/\b(moodu|three|teen)\b/i.test(cleaned)) return 3;
  if (/\b(nalugu|four|char)\b/i.test(cleaned)) return 4;
  if (/\b(aidu|five|paanch)\b/i.test(cleaned)) return 5;
  if (/\b(aaru|aru|six|chhe)\b/i.test(cleaned)) return 6;
  if (/\b(edu|seven|saat)\b/i.test(cleaned)) return 7;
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
  if (/[?]/.test(lower)) return undefined; // Never mutate payment on a question
  const wantsCod = /\b(cod|cash|cash on delivery|offline)\b/i.test(lower);
  const wantsUpi = /\b(upi|online|gpay|google pay|phonepe|phone pe|paytm|qr)\b/i.test(lower);
  if (wantsCod && wantsUpi) return undefined; // Ambiguous ("UPI or cash?")
  if (wantsCod) return 'cod';
  if (wantsUpi) return 'upi';
  return undefined;
}

function isAffirmative(text: string): boolean {
  const t = text.trim();
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  if (wordCount > 3) return false; // Never submit on "yes add 2 basmati"
  return /^(yes|yeah|yep|yup|ok|okay|confirm|done|sure|avunu|chey|cheyandi|ha|haa|proceed|place order|book)(\s+(order|please|bro|sir|anna|confirm))?[.!]?$/i.test(
    t
  );
}

function isGreeting(text: string): boolean {
  const t = text.trim();
  const wordCount = t.split(/\s+/).filter(Boolean).length;
  if (wordCount > 4) return false; // Never hijack "home delivery available?" or "menu for biryani?"
  return /^(hi+|hello+|hey+|namaste|namaskaram|start|good\s+(morning|afternoon|evening)|హాయ్|హలో|నమస్కారం|నమస్తే)\b/i.test(
    t
  );
}

function isMeaningfulAreaLabel(area?: string | null): boolean {
  if (!area) return false;
  const cleaned = area.trim().toLowerCase();
  if (cleaned.length < 3) return false;
  return !/^(shared pin|shared whatsapp pin|hyd|hyderabad|telangana|ts|tg|home|here)$/i.test(cleaned);
}

function buildCatalogListMenu(products: Product[]): InteractiveListMenu {
  const rows = products
    .filter((p) => p.isActive && p.stockQty > 0)
    .slice(0, 10)
    .map((p) => {
      const size = p.unitLabel.replace(/\s*bag$/i, '').trim();
      const base = p.name
        .replace(/\s*\(Old\)/i, '')
        .replace(/\s*Premium/i, '')
        .replace(/\s*Everyday/i, '')
        .replace(/Single Polish\s*/i, '')
        .replace(/Telangana\s*/i, '')
        .trim();
      const maxBase = Math.max(8, 24 - size.length - 1);
      const shortName = `${base.slice(0, maxBase)} ${size}`.slice(0, 24);
      return {
        id: `pick_${p.id}`,
        title: shortName,
        description: `Retail ₹${p.retailPrice.toLocaleString('en-IN')} · WS ₹${p.wholesalePrice.toLocaleString('en-IN')} (${p.wholesaleMinQty}+) · ${p.stockQty} left`.slice(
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
      `• ${l.qty}× *${cleanProductDisplayName(l.product.name, l.product.unitLabel)}* — ₹${l.lineTotal.toLocaleString('en-IN')}${l.pricingTier === 'wholesale' ? ' _wholesale_' : ''}`
  );
  const cleanArea = isMeaningfulAreaLabel(draft.deliveryArea)
    ? draft.deliveryArea
    : draft.deliveryLat != null
      ? 'Map pin saved'
      : null;
  return [
    ...lines,
    `Delivery: ${q.deliveryFee === 0 ? '*FREE*' : `₹${q.deliveryFee.toLocaleString('en-IN')}`}`,
    `*Total: ₹${q.totalAmount.toLocaleString('en-IN')}*`,
    cleanArea ? `📍 ${cleanArea}` : null,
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
  const size = product.unitLabel.replace(/\s*bag$/i, '').trim();
  const clean = product.name
    .replace(/\s*\(Old\)/i, '')
    .replace(/\s*Premium/i, '')
    .replace(/\s*Everyday/i, '')
    .replace(/Single Polish\s*/i, '')
    .replace(/Telangana\s*/i, '')
    .trim();
  const maxClean = Math.max(6, 20 - 6 - size.length - 1);
  return `Order ${clean.slice(0, maxClean)} ${size}`.slice(0, 20);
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
  if (!draft.items?.length && !draft.pendingProductId && !draft.pendingQty) return false;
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
      { id: 'cmd_owner', title: 'ఓనర్ సహాయం' },
    ];
  }
  return [
    { id: 'cmd_catalog', title: 'Rice Rates' },
    hasPreviousOrder
      ? { id: 'cmd_reorder', title: 'Order Again' }
      : { id: 'cmd_my_orders', title: 'My Orders' },
    { id: 'cmd_owner', title: 'Talk to Owner' },
  ];
}

function myOrdersButtons(hasOrders: boolean, lang: 'en' | 'te'): InteractiveButton[] {
  if (lang === 'te') {
    return hasOrders
      ? [
          { id: 'cmd_last_bill', title: 'చివరి బిల్ PDF' },
          { id: 'cmd_reorder', title: 'మళ్ళీ ఆర్డర్' },
          { id: 'cmd_owner', title: 'ఓనర్ సహాయం' },
        ]
      : [
          { id: 'cmd_catalog', title: 'బియ్యం రేట్లు' },
          { id: 'cmd_owner', title: 'ఓనర్ సహాయం' },
        ];
  }
  return hasOrders
    ? [
        { id: 'cmd_last_bill', title: 'Get Bill PDF' },
        { id: 'cmd_reorder', title: 'Order Again' },
        { id: 'cmd_owner', title: 'Talk to Owner' },
      ]
    : [
        { id: 'cmd_catalog', title: 'Rice Rates' },
        { id: 'cmd_owner', title: 'Talk to Owner' },
      ];
}

function ownerDoneButtons(lang: 'en' | 'te'): InteractiveButton[] {
  if (lang === 'te') {
    return [
      { id: 'cmd_catalog', title: 'బియ్యం రేట్లు' },
      { id: 'cmd_my_orders', title: 'నా ఆర్డర్లు' },
    ];
  }
  return [
    { id: 'cmd_catalog', title: 'Rice Rates' },
    { id: 'cmd_my_orders', title: 'My Orders' },
  ];
}

function qtyButtons(lang: 'en' | 'te', product?: Product): InteractiveButton[] {
  const wsQty = product?.wholesaleMinQty && product.wholesaleMinQty <= 6 ? product.wholesaleMinQty : 5;
  if (lang === 'te') {
    return [
      { id: 'qty_1', title: '1 బస్తా' },
      { id: 'qty_2', title: '2 బస్తాలు' },
      { id: `qty_${wsQty}`, title: `${wsQty} బస్తాలు` },
    ];
  }
  return [
    { id: 'qty_1', title: '1 Bag' },
    { id: 'qty_2', title: '2 Bags' },
    { id: `qty_${wsQty}`, title: `${wsQty} Bags (WS)`.slice(0, 20) },
  ];
}

function buttonsForDraftStage(draft: ConversationDraft, products: Product[] = []): InteractiveButton[] {
  const lang = draft.lang || 'en';
  if (draft.items && draft.items.length > 0) {
    if (!draft.deliveryArea && draft.deliveryLat == null) {
      return [
        { id: 'cmd_change_qty', title: lang === 'te' ? 'సంఖ్య మార్చు' : 'Change Qty' },
        { id: 'cancel_draft', title: lang === 'te' ? 'రద్దు' : 'Cancel' },
      ];
    }
    if (!draft.paymentMethod) {
      return [
        { id: 'pay_upi', title: 'UPI / Online' },
        { id: 'pay_cod', title: 'Cash on Delivery' },
        { id: 'cancel_draft', title: lang === 'te' ? 'రద్దు' : 'Cancel' },
      ];
    }
    return [
      { id: 'confirm_order', title: lang === 'te' ? 'ఆర్డర్ కన్ఫర్మ్' : 'Confirm Order' },
      { id: 'cmd_change_qty', title: lang === 'te' ? 'సంఖ్య మార్చు' : 'Change Qty' },
      { id: 'cancel_draft', title: lang === 'te' ? 'రద్దు' : 'Cancel' },
    ];
  }
  if (draft.pendingProductId) {
    const p = products.find((x) => x.id === draft.pendingProductId);
    return qtyButtons(lang, p);
  }
  return homeButtons(false, lang);
}

function buttonsForGeminiReply(
  replyText: string,
  products: Product[],
  draft: ConversationDraft
): InteractiveButton[] {
  if (draft.items && draft.items.length > 0) {
    return buttonsForDraftStage(draft, products);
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
  const t = text.trim();
  if (/^(హైదరాబాద్|సికింద్రాబాద్|తెలంగాణ|ఇల్లు|ఇక్కడ)$/.test(t)) return true;
  const cleaned = t.toLowerCase().replace(/[^a-z\s]/g, '').trim();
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

  const lang = next.lang || 'en';
  if (!next.deliveryArea && next.deliveryLat == null) {
    next.stage = 'awaiting_area';
    await repo.setDraft(tenant.id, phone, stampDraft(next));
    // Option 2 Express Repeat Checkout: reuse real saved pin for repeat customers!
    const allOrders = await repo.listOrders(tenant.id);
    const savedOrder = allOrders.find(
      (o) =>
        samePhoneDigits(o.customerPhone, phone) &&
        o.deliveryLat != null &&
        o.deliveryLng != null &&
        isMeaningfulAreaLabel(o.deliveryArea)
    );
    if (savedOrder) {
      const savedLabel = savedOrder.deliveryArea!;
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: phone,
        content:
          lang === 'te'
            ? `${prefix}${block}\n\nగత చిరునామా *${savedLabel}* కు డెలివరీ చేయాలా?`
            : `${prefix}${block}\n\nDeliver to your saved address?\n📍 *${savedLabel}*`,
        buttons: [
          { id: 'use_saved_area', title: lang === 'te' ? 'అదే చిరునామా' : 'Use Saved Address' },
          { id: 'new_area', title: lang === 'te' ? 'కొత్త లొకేషన్' : 'New Location' },
          { id: 'cancel_draft', title: lang === 'te' ? 'రద్దు' : 'Cancel' },
        ],
        engine: params.engine,
        sourceChannel,
      });
      return { reply, draft: next };
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: phone,
      content:
        lang === 'te'
          ? `${prefix}${block}\n\nడెలివరీ కోసం కింది *Send location* బటన్ నొక్కండి — లేదా మీ ఏరియా & ల్యాండ్‌మార్క్ టైప్ చేయండి.`
          : `${prefix}${block}\n\nShare your delivery location below — or type your area & landmark.`,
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
      content:
        lang === 'te'
          ? `${prefix}${block}\n\nచెల్లింపు విధానాన్ని ఎంచుకోండి (UPI లేదా Cash on Delivery):`
          : `${prefix}${block}\n\nChoose payment method (UPI or Cash on Delivery):`,
      buttons: buttonsForDraftStage(next, products),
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
    content:
      lang === 'te'
        ? `${prefix}${block}\n\nఈ ఆర్డర్‌ను కన్ఫర్మ్ చేయాలా?`
        : `${prefix}${block}\n\nConfirm to place this order?`,
    footer:
      next.paymentMethod === 'upi'
        ? lang === 'te'
          ? 'అప్రూవల్ తర్వాత PDF బిల్ & UPI QR వస్తుంది'
          : 'PDF bill & UPI QR sent after approval'
        : lang === 'te'
          ? 'అప్రూవల్ తర్వాత PDF బిల్ వస్తుంది'
          : 'PDF bill sent after approval',
    buttons: buttonsForDraftStage(next, products),
    engine: params.engine,
    sourceChannel,
  });
  return { reply, draft: next };
}

async function runOwnerGeminiAssistant(
  tenant: Tenant,
  products: Product[],
  orders: Awaited<ReturnType<typeof repo.listOrders>>,
  text: string
): Promise<string | null> {
  if (!isGeminiConfigured()) return null;
  try {
    const customers = await repo.listCustomers(tenant.id);
    const google = createGoogle({ apiKey: appConfig.geminiApiKey });
    const agent = new ToolLoopAgent({
      model: google(appConfig.geminiModel),
      stopWhen: isStepCount(4),
      providerOptions: {
        google: { thinkingConfig: { thinkingLevel: 'minimal' } },
      },
      instructions: `You are the crisp, trustworthy Digital Munim (shop assistant) for ${tenant.name} (${tenant.city}) speaking ONLY to the business owner ${tenant.ownerName}.
RULES:
1. Answer in 2–5 short crisp lines using EXACT numbers from tool results — never guess or fabricate sales/balances.
2. Mirror the owner's language (natural Telugu/Tenglish or English).
3. Use WhatsApp *single asterisks* for bold (never **double**). Format rupees with commas (₹1,450) and phones with +91 spacing.
4. NEVER show internal IDs like prod_sm25 or raw JSON.
5. For toggles (disable/out-of-stock/enable a rice variety), call \`toggle_product_availability\` and confirm briefly.
6. Stay focused on shop operations (sales, pending payments, customers, stock, products). No SEO/fluff/essays.

Catalog summary (use internal_id only in tool calls):
${products
  .map(
    (p) =>
      `- ${p.name} (${p.unitLabel}) [internal_id=${p.id}]: Retail ₹${p.retailPrice}, WS ₹${p.wholesalePrice}, Stock ${p.stockQty}, Active=${p.isActive}`
  )
  .join('\n')}`,
      tools: {
        get_sales_report: tool({
          description: 'Get real sales totals, bag counts, order counts, and top-selling varieties for the last N days (1=today, 7=this week, 30=this month).',
          inputSchema: z.object({
            days: z.number().int().min(1).max(30).optional().describe('Window in days (1=today, 7=week, 30=month)'),
          }),
          execute: async ({ days }) => {
            const windowDays = days || 1;
            const cutoff = Date.now() - windowDays * 24 * 60 * 60 * 1000;
            const inWindow = orders.filter(
              (o) => o.status !== 'rejected' && Date.parse(o.createdAt) >= cutoff
            );
            const totalRevenue = inWindow.reduce((s, o) => s + o.totalAmount, 0);
            const paidAmount = inWindow
              .filter((o) => o.paymentStatus === 'paid')
              .reduce((s, o) => s + o.totalAmount, 0);
            const unpaidAmount = totalRevenue - paidAmount;
            const byProduct = new Map<string, { name: string; bags: number; revenue: number }>();
            for (const o of inWindow) {
              for (const it of o.items) {
                const label = cleanProductDisplayName(it.productName, it.unitLabel);
                const cur = byProduct.get(label) || { name: label, bags: 0, revenue: 0 };
                cur.bags += it.qty;
                cur.revenue += it.lineTotal;
                byProduct.set(label, cur);
              }
            }
            const topVarieties = [...byProduct.values()].sort((a, b) => b.bags - a.bags);
            return {
              windowDays,
              orderCount: inWindow.length,
              totalRevenue,
              paidAmount,
              unpaidAmount,
              awaitingApproval: inWindow.filter((o) => o.status === 'awaiting_approval').length,
              outForDelivery: inWindow.filter((o) => o.status === 'out_for_delivery').length,
              delivered: inWindow.filter((o) => o.status === 'delivered').length,
              totalBagsSold: topVarieties.reduce((s, v) => s + v.bags, 0),
              topVarieties,
            };
          },
        }),
        get_pending_payments: tool({
          description: 'List customers with unpaid active orders and total pending balance.',
          inputSchema: z.object({
            limit: z.number().int().min(1).max(15).optional().describe('Max unpaid orders to return'),
          }),
          execute: async ({ limit }) => {
            const unpaid = orders.filter(
              (o) => o.status !== 'rejected' && o.paymentStatus === 'unpaid'
            );
            const totalPending = unpaid.reduce((s, o) => s + o.totalAmount, 0);
            return {
              totalPending,
              unpaidCount: unpaid.length,
              items: unpaid.slice(0, limit || 10).map((o) => ({
                orderNumber: o.orderNumber,
                customerName: o.customerName,
                phone: formatIndianPhone(o.customerPhone),
                amount: o.totalAmount,
                paymentMethod: o.paymentMethod === 'upi' ? 'UPI' : 'COD',
                status: o.status,
              })),
            };
          },
        }),
        lookup_customer: tool({
          description: 'Look up a customer by name or phone digits to see order history, total spent, and pending balance.',
          inputSchema: z.object({
            query: z.string().min(1).describe('Customer name or phone digits'),
          }),
          execute: async ({ query }) => {
            const q = query.toLowerCase().trim();
            const qDigits = q.replace(/[^\d]/g, '');
            const matches = customers.filter(
              (c) =>
                c.name.toLowerCase().includes(q) ||
                (qDigits.length >= 4 && c.phone.replace(/[^\d]/g, '').includes(qDigits))
            );
            if (matches.length === 0) return { found: false, matches: [] };
            return {
              found: true,
              matches: matches.slice(0, 5).map((c) => {
                const custOrders = orders.filter(
                  (o) => o.status !== 'rejected' && samePhoneDigits(o.customerPhone, c.phone)
                );
                const totalSpent = custOrders.reduce((s, o) => s + o.totalAmount, 0);
                const pendingBalance = custOrders
                  .filter((o) => o.paymentStatus === 'unpaid')
                  .reduce((s, o) => s + o.totalAmount, 0);
                const last = custOrders[0];
                return {
                  name: c.name,
                  phone: formatIndianPhone(c.phone),
                  area: c.area,
                  orderCount: custOrders.length,
                  totalSpent,
                  pendingBalance,
                  lastOrder: last
                    ? {
                        orderNumber: last.orderNumber,
                        amount: last.totalAmount,
                        status: last.status,
                        items: last.items.map((i) => `${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`),
                      }
                    : null,
                };
              }),
            };
          },
        }),
        get_inventory_status: tool({
          description: 'List current stock levels, retail/wholesale prices, and active status of rice varieties.',
          inputSchema: z.object({
            lowStockOnly: z.boolean().optional().describe('Set true to return only low-stock varieties'),
          }),
          execute: async ({ lowStockOnly }) => {
            const list = lowStockOnly
              ? products.filter((p) => p.stockQty <= tenant.lowStockLimit)
              : products;
            return {
              lowStockLimit: tenant.lowStockLimit,
              items: list.map((p) => ({
                name: cleanProductDisplayName(p.name, p.unitLabel),
                retailPrice: p.retailPrice,
                wholesalePrice: p.wholesalePrice,
                stockQty: p.stockQty,
                isActive: p.isActive,
                isLowStock: p.stockQty <= tenant.lowStockLimit,
              })),
            };
          },
        }),
        toggle_product_availability: tool({
          description: 'Enable or disable a rice variety in the live WhatsApp catalog (e.g. out of stock / hide or re-enable).',
          inputSchema: z.object({
            productId: z.string().describe('Internal product ID from catalog'),
            isActive: z.boolean().describe('false to hide/disable, true to re-enable'),
          }),
          execute: async ({ productId, isActive }) => {
            const target = products.find((p) => p.id === productId);
            if (!target) return { ok: false, error: 'Product not found' };
            const updated = await repo.updateProduct(tenant.id, target.id, { isActive });
            await repo.addEvent(
              tenant.id,
              'catalog_updated',
              `${target.name} (${target.unitLabel}) marked ${isActive ? 'ACTIVE' : 'HIDDEN'} by owner via WhatsApp`,
              { productId: target.id, isActive }
            );
            return {
              ok: Boolean(updated),
              name: cleanProductDisplayName(target.name, target.unitLabel),
              isActive,
            };
          },
        }),
      },
    });

    const result = await agent.generate({ prompt: text });
    const cleaned = sanitizeWhatsAppMarkdown(result.text || '');
    return cleaned || null;
  } catch (err) {
    console.warn('[KaryaFlow] Owner Gemini assistant error:', err instanceof Error ? err.message : err);
    return null;
  }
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

  const ownerMenuButtons: InteractiveButton[] = [
    { id: 'owner_summary', title: 'Today Summary' },
    { id: 'owner_pending', title: 'Pending Orders' },
    { id: 'owner_low_stock', title: 'Low Stock' },
  ];

  if (input.buttonId) {
    try {
      if (input.buttonId === 'cancel_owner') {
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content: 'Cancelled — no changes made.',
          buttons: ownerMenuButtons,
          engine: 'system',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
      }
      if (input.buttonId === 'owner_summary') {
        const [productsNow, ordersNow] = await Promise.all([
          repo.listProducts(tenant.id),
          repo.listOrders(tenant.id),
        ]);
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content: buildOwnerSummaryText(tenant, ordersNow, productsNow),
          buttons: ownerMenuButtons,
          engine: 'local-engine',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
      }
      if (input.buttonId === 'owner_pending') {
        const ordersNow = await repo.listOrders(tenant.id);
        const pending = ordersNow.filter((o) => o.status === 'awaiting_approval').slice(0, 5);
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content:
            pending.length > 0
              ? `⏳ *Pending Approval (${pending.length})*\n\n` +
                pending
                  .map(
                    (o) =>
                      `• *#${o.orderNumber}* — ${o.customerName} · ₹${o.totalAmount.toLocaleString('en-IN')} (${o.paymentMethod.toUpperCase()})`
                  )
                  .join('\n')
              : '✅ No orders awaiting approval right now.',
          buttons: pending.length === 1
            ? [
                { id: `approve_${pending[0].id}`, title: 'Approve Order' },
                { id: `editfee_${pending[0].id}`, title: 'Edit Fee' },
                { id: `reject_${pending[0].id}`, title: 'Reject' },
              ]
            : ownerMenuButtons,
          engine: 'local-engine',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
      }
      if (input.buttonId === 'owner_low_stock') {
        const productsNow = await repo.listProducts(tenant.id);
        const low = productsNow.filter((p) => p.stockQty <= tenant.lowStockLimit);
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content:
            low.length > 0
              ? `⚠️ *Low Stock Alert* (≤ ${tenant.lowStockLimit} bags)\n` +
                low.map((p) => `• *${cleanProductDisplayName(p.name, p.unitLabel)}*: ${p.stockQty} left`).join('\n')
              : '✅ All rice varieties are well stocked!',
          buttons: ownerMenuButtons,
          engine: 'local-engine',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
      }
      if (input.buttonId.startsWith('editfee_')) {
        const orderId = input.buttonId.replace('editfee_', '');
        const existing = await repo.getOrder(tenant.id, orderId);
        if (!existing) throw new Error('Order not found');
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content: `🚚 Choose delivery fee to approve *#${existing.orderNumber}* (current: ₹${existing.deliveryFee.toLocaleString('en-IN')}):`,
          buttons: [
            { id: `approvefee_0_${orderId}`, title: '₹0 (Free)' },
            { id: `approvefee_50_${orderId}`, title: '₹50 Fee' },
            { id: `approvefee_100_${orderId}`, title: '₹100 Fee' },
          ],
          engine: 'system',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
      }
      if (input.buttonId.startsWith('approvefee_')) {
        const parts = input.buttonId.split('_');
        const deliveryFee = Number(parts[1]) || 0;
        const orderId = parts.slice(2).join('_');
        const res = await approveOrderWorkflow({ tenant, orderId, deliveryFee });
        return {
          latencyMs: Date.now() - started,
          engine: 'local-engine',
          replies: [res.ownerMessage],
          ownerAlerts: [],
          driverAlerts: [],
          order: res.order,
        };
      }
      if (input.buttonId.startsWith('confirmprice_')) {
        const parts = input.buttonId.split('_');
        const newRetail = Number(parts.pop());
        const productId = parts.slice(1).join('_');
        if (productId && Number.isFinite(newRetail) && newRetail > 0) {
          const updated = await repo.updateProduct(tenant.id, productId, {
            retailPrice: newRetail,
            wholesalePrice: Math.max(100, newRetail - Math.round(newRetail * 0.05)),
          });
          if (updated) {
            await repo.addEvent(
              tenant.id,
              'price_updated',
              `Rate updated: ${updated.name} (${updated.unitLabel}) → ₹${updated.retailPrice} / ₹${updated.wholesalePrice}`,
              { productId: updated.id }
            );
            const msg = await sendAndStoreReply({
              tenant,
              toPhone: tenant.ownerPhone,
              content: `✅ Confirmed! *${cleanProductDisplayName(updated.name, updated.unitLabel)}*\nRetail: *₹${updated.retailPrice.toLocaleString('en-IN')}* · Wholesale: *₹${updated.wholesalePrice.toLocaleString('en-IN')}*`,
              buttons: ownerMenuButtons,
              engine: 'local-engine',
              sourceChannel: input.sourceChannel,
            });
            return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
          }
        }
      }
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
          content: `🚚 *#${res.order.orderNumber}* marked Out for Delivery!${res.driverMessage ? ` Alert sent to ${cleanDriverLabel(tenant.driverName)}.` : ''}`,
          buttons: res.order.paymentStatus === 'unpaid'
            ? [{ id: `paid_${res.order.id}`, title: 'Mark Paid' }, { id: `delivered_${res.order.id}`, title: 'Mark Delivered' }]
            : [{ id: `delivered_${res.order.id}`, title: 'Mark Delivered' }],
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
      if (input.buttonId.startsWith('delivered_')) {
        const orderId = input.buttonId.replace('delivered_', '');
        const ord = await markDeliveredWorkflow(tenant, orderId);
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content: `✅ *#${ord.orderNumber}* marked Delivered! Customer notified.`,
          buttons: ord.paymentStatus === 'unpaid' ? [{ id: `paid_${ord.id}`, title: 'Mark Paid' }, ...ownerMenuButtons.slice(0, 2)] : ownerMenuButtons,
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
      if (input.buttonId.startsWith('paid_')) {
        const orderId = input.buttonId.replace('paid_', '');
        const ord = await markPaidWorkflow(tenant, orderId);
        const msg = await sendAndStoreReply({
          tenant,
          toPhone: tenant.ownerPhone,
          content: `✅ *#${ord.orderNumber}* marked *PAID* (₹${ord.totalAmount.toLocaleString('en-IN')}). Customer notified.`,
          buttons: ownerMenuButtons,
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
    } catch (err) {
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: `Could not complete that action (${err instanceof Error ? err.message : 'order unavailable'}).`,
        buttons: ownerMenuButtons,
        engine: 'system',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts: [] };
    }
  }

  const [products, orders] = await Promise.all([
    repo.listProducts(tenant.id),
    repo.listOrders(tenant.id),
  ]);

  // Only catch simple direct stock update/check commands; route rich questions ("out of stock chey") to Owner Assistant!
  if (lower.includes('stock') && !/\b(disable|enable|hide|show|off|on|stop|bandh|remove|activate|out\s+of\s+stock|unavailable|khatam|ayipoy|week|month|sold|ammayi)\b/i.test(lower)) {
    const product = matchProductInText(text, products);
    const numMatch = text.replace(/\b(10|25|50)\s*kgs?\b/gi, '').match(/\b(\d{1,4})\b/);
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

  // Owner quick text approve with optional fee or discount: "approve SLM-104 fee 50"
  const ownerApproveMatch = text.match(/approve\s+#?([a-z]+-\d+)(?:\s+(fee|delivery|discount|disc)\s+(\d{1,5}))?/i);
  if (ownerApproveMatch) {
    const orderNum = ownerApproveMatch[1].toUpperCase();
    const target = orders.find((o) => o.orderNumber.toUpperCase() === orderNum);
    if (target) {
      const adjType = ownerApproveMatch[2]?.toLowerCase();
      const adjVal = ownerApproveMatch[3] ? Number(ownerApproveMatch[3]) : undefined;
      const res = await approveOrderWorkflow({
        tenant,
        orderId: target.id,
        deliveryFee: adjType === 'fee' || adjType === 'delivery' ? adjVal : undefined,
        discount: adjType === 'discount' || adjType === 'disc' ? adjVal : undefined,
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [res.ownerMessage],
        ownerAlerts: [],
        driverAlerts: [],
        order: res.order,
      };
    }
  }

  const priceMatch = text.replace(/\b(10|25|50)\s*kgs?\b/gi, '').match(/\b(\d{3,5})\b/);
  const matchedProduct = matchProductInText(text, products);
  if (matchedProduct && priceMatch) {
    const newRetail = Number(priceMatch[1]);
    const isWholesaleOnly = lower.includes('wholesale');
    const currentPrice = isWholesaleOnly ? matchedProduct.wholesalePrice : matchedProduct.retailPrice;
    const pctChange = Math.abs(newRetail - currentPrice) / Math.max(1, currentPrice);
    // Sanity guard: ask confirmation on big price swings (>15%) so typos never break live rates!
    if (!isWholesaleOnly && pctChange > 0.15) {
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: `⚠️ Confirm big price change for *${cleanProductDisplayName(matchedProduct.name, matchedProduct.unitLabel)}*?\nCurrent: ₹${currentPrice.toLocaleString('en-IN')} → New: *₹${newRetail.toLocaleString('en-IN')}*`,
        buttons: [
          { id: `confirmprice_${matchedProduct.id}_${newRetail}`, title: `Set ₹${newRetail}`.slice(0, 20) },
          { id: 'cancel_owner', title: 'Cancel' },
        ],
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
    }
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
      content: `✅ Daily rate updated!\n*${cleanProductDisplayName(matchedProduct.name, matchedProduct.unitLabel)}*\nRetail: *₹${updated?.retailPrice.toLocaleString('en-IN')}*  |  Wholesale: *₹${updated?.wholesalePrice.toLocaleString('en-IN')}*`,
      buttons: ownerMenuButtons,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
  }

  const ownerWords = lower.split(/\s+/).filter(Boolean).length;
  const isDirectSummaryCmd =
    ownerWords <= 3 &&
    /^(today|summary|orders|today\s+orders|today\s+summary|pending|payments?|report|hisab|status|dashboard)$/i.test(
      lower.trim()
    );
  if (isDirectSummaryCmd) {
    const msg = await sendAndStoreReply({
      tenant,
      toPhone: tenant.ownerPhone,
      content: buildOwnerSummaryText(tenant, orders, products),
      buttons: ownerMenuButtons,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts };
  }

  // Natural language / voice questions -> Owner Digital Munim (Gemini + live Supabase tools!)
  if (
    isGeminiConfigured() &&
    !/^\s*(hi+|hello+|hey+|help|menu|commands?)\s*[?!.]*\s*$/i.test(lower)
  ) {
    const ownerAiReply = await runOwnerGeminiAssistant(tenant, products, orders, text);
    if (ownerAiReply) {
      const msg = await sendAndStoreReply({
        tenant,
        toPhone: tenant.ownerPhone,
        content: ownerAiReply,
        buttons: ownerMenuButtons,
        engine: 'gemini',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'gemini', replies: [msg], ownerAlerts: [], driverAlerts };
    }
  }

  const help = await sendAndStoreReply({
    tenant,
    toPhone: tenant.ownerPhone,
    content: [
      `Hi ${tenant.ownerName}! *Owner Assistant* ready:`,
      '• Ask anything: _"Ee week Sona Masoori enni bags ammayi?"_',
      '• Dues / CRM: _"Pending payments evari daggara?"_ / _"Karthik balance?"_',
      '• Edit: _"Sona 25kg 1490 chey"_ · _"Brown rice disable chey"_',
      '• Or tap a quick button below:',
    ].join('\n'),
    buttons: ownerMenuButtons,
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
    `Reply warmly and concisely (under 4 short lines) in ${draft.lang === 'te' ? 'natural Telugu/Tenglish' : 'English or Telugu matching the customer'}.`,
    `STRICT: We accept ONLY UPI (PhonePe/GPay/Paytm) or Cash on Delivery (COD). We do NOT accept Card, Credit Card, Debit Card, or Wallet.`,
    `Never show internal IDs like prod_sm25. Never say "Reply Help" without being truthful.`,
    `For health/diet questions (e.g. sugar/diabetes), suggest Single Polish Brown Rice with real price and add a short note to follow doctor's advice.`,
    `For off-topic chat (jokes, cricket, politics, coding), politely redirect to rice rates & orders in 1 line.`,
    `Use WhatsApp *single asterisks* for bold (never **double**). Free delivery on ${tenant.freeDeliveryMinBags}+ bags.`,
    `Current cart: ${JSON.stringify({ items: draft.items || [], area: draft.deliveryArea || null, payment: draft.paymentMethod || null })}.`,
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
    return sanitizeWhatsAppMarkdown(reply);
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
        // gemini-3.5-flash-lite rejects thinkingBudget: 0; thinkingLevel: 'minimal' works!
        google: { thinkingConfig: { thinkingLevel: 'minimal' } },
      },
      instructions: `You are the friendly WhatsApp sales assistant for ${tenant.name} (${tenant.city}).
STRICT RULES:
1. NEVER mention internal IDs like "prod_sm25", "SKU", "draft", or JSON. Use real rice names only.
2. Keep replies SHORT & crisp (2–4 short lines max, friendly natural Telugu/Tenglish/Hindi/English mirroring the customer).
3. PAYMENT RULE: We accept ONLY **UPI** (PhonePe / GPay / Paytm) or **Cash on Delivery (COD)**. NEVER mention Card, Credit Card, Debit Card, EMI, or Wallet — we do NOT accept them!
4. Formatting: Use WhatsApp *single asterisks* for bold, never **double**. Format Indian phone numbers cleanly.
5. REMEMBER the conversation history and current cart below — never ask for something the customer already told you!
6. Free delivery at ${tenant.freeDeliveryMinBags}+ bags (₹${tenant.defaultDeliveryFee} fee below).
7. Always guide to the single next missing step (variety → qty → area → payment → confirm).
8. For health/diet questions (e.g., sugar/diabetes, weight loss, elders), recommend the best matching rice from our catalog (usually Single Polish Brown Rice for lower GI) WITH its exact live retail & wholesale price, and add a short friendly note to follow doctor's advice.
9. For order status / delivery questions, call the \`get_my_orders\` tool FIRST so you always give accurate live status and driver details.
10. Stay STRICTLY on rice mill business topics (varieties, prices, stock, orders, delivery, payments). For unrelated off-topic chat (jokes, cricket, coding, politics), politely reply in 1 line that you only help with ${tenant.name} orders and rates.

Catalog:
${products
  .filter((p) => p.isActive && p.stockQty > 0)
  .map(
    (p) =>
      `- ${p.name} (${p.unitLabel}) [internal_id=${p.id}]: Retail ₹${p.retailPrice}, Wholesale(${p.wholesaleMinQty}+) ₹${p.wholesalePrice}, Stock ${p.stockQty}`
  )
  .join('\n')}

Current cart state: ${JSON.stringify(latestDraft)}
Recent chat history:
${recentTranscript || '(start of conversation)'}`,
      tools: {
        get_my_orders: tool({
          description: 'Fetch this customer’s real recent orders, status, payment status, and driver contact',
          inputSchema: z.object({
            limit: z.number().int().min(1).max(5).optional().describe('Max recent orders to return'),
          }),
          execute: async ({ limit }) => {
            const allOrders = await repo.listOrders(tenant.id);
            const mine = allOrders
              .filter((o) => samePhoneDigits(o.customerPhone, customerPhone))
              .slice(0, limit || 3);
            return mine.map((o) => ({
              orderNumber: o.orderNumber,
              status: o.status,
              paymentMethod: o.paymentMethod === 'upi' ? 'UPI' : 'Cash on Delivery',
              paymentStatus: o.paymentStatus,
              totalAmount: o.totalAmount,
              deliveryArea: o.deliveryArea,
              items: o.items.map((i) => `${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`),
              driverName: o.status === 'out_for_delivery' ? cleanDriverLabel(tenant.driverName) : null,
              driverPhone: o.status === 'out_for_delivery' ? formatIndianPhone(tenant.driverPhone) : null,
            }));
          },
        }),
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
            const validItems = args.items
              ?.map((it) => {
                const prod = products.find((p) => p.id === it.productId && p.isActive && p.stockQty > 0);
                if (!prod) return null;
                return { productId: prod.id, qty: Math.min(it.qty, prod.stockQty) };
              })
              .filter((x): x is { productId: string; qty: number } => x !== null);
            latestDraft = stampDraft({
              ...cur,
              ...(validItems && validItems.length > 0 ? { items: validItems } : {}),
              ...(args.deliveryArea ? { deliveryArea: args.deliveryArea } : {}),
              ...(args.paymentMethod ? { paymentMethod: args.paymentMethod } : {}),
              awaitingConfirmation: Boolean(
                (validItems?.length || cur.items?.length) &&
                  (args.deliveryArea || cur.deliveryArea) &&
                  (args.paymentMethod || cur.paymentMethod)
              ),
            });
            await repo.setDraft(tenant.id, customerPhone, latestDraft);
            return calculateQuote(tenant, products, latestDraft.items || []);
          },
        }),
        submit_order: tool({
          description: 'Submit the confirmed order for owner approval ONLY when items, deliveryArea, paymentMethod are all set and user explicitly confirmed',
          inputSchema: z.object({
            paymentMethod: z.enum(['upi', 'cod']).optional(),
          }),
          execute: async ({ paymentMethod }) => {
            const cur = await repo.getDraft(tenant.id, customerPhone);
            if (!cur.items || cur.items.length === 0) return { error: 'Cart is empty' };
            if (!cur.deliveryArea && cur.deliveryLat == null) return { error: 'Delivery location missing' };
            const chosenPay = cur.paymentMethod || paymentMethod;
            if (!chosenPay) return { error: 'Payment method (UPI or COD) missing' };
            const res = await submitOrderAndAlertOwner({
              tenant,
              customer,
              items: cur.items,
              paymentMethod: chosenPay,
              deliveryArea: cur.deliveryArea,
              deliveryAddress: cur.deliveryAddress,
              deliveryLat: cur.deliveryLat,
              deliveryLng: cur.deliveryLng,
              sourceChannel: input.sourceChannel,
            });
            createdOrder = res.order;
            ownerAlerts.push(res.ownerAlert);
            latestDraft = cur.lang ? { lang: cur.lang } : {};
            await repo.setDraft(tenant.id, customerPhone, latestDraft);
            return { orderNumber: res.order.orderNumber, totalAmount: res.order.totalAmount };
          },
        }),
      },
    });

    const promptText = input.voiceTranscript
      ? `[Customer voice note]: ${input.voiceTranscript}`
      : text;

    const result = await agent.generate({ prompt: promptText });
    const cleaned = sanitizeWhatsAppMarkdown(result.text || '');
    if (!cleaned && !createdOrder) {
      return null;
    }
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

  // Transcribe voice notes upfront so BOTH owner and customer voice notes work seamlessly!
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

  if (samePhoneDigits(input.fromPhone, tenant.ownerPhone)) {
    return handleOwnerMessage(tenant, {
      ...input,
      ...(resolvedVoiceTranscript ? { voiceTranscript: resolvedVoiceTranscript } : {}),
    });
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

  // ── 0. Handle stickers / images / media politely ──────────────────────────
  if (rawText === '[sticker]' || rawText === '[image]' || rawText === '[video]' || rawText === '[document]' || rawText === '[contact]') {
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? 'ధన్యవాదాలు! ఆర్డర్ కోసం కింది బటన్ నొక్కండి లేదా బియ్యం పేరు & బస్తాల సంఖ్య టైప్ చేయండి (ఉదా: *2 bags Sona Masoori 25kg*).'
        : 'Thanks! Tap a button below or type the rice variety & bag count (e.g. *2 bags Sona Masoori 25kg*).',
      buttons: buttonsForDraftStage(draft, products),
      engine: 'system',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Handle failed voice note transcription gracefully
  if (input.messageType === 'voice' && !resolvedVoiceTranscript && (!rawText || /^voice note/i.test(rawText))) {
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? 'వాయిస్ నోట్ స్పష్టంగా వినపడలేదు 🙏 దయచేసి మళ్ళీ పంపండి లేదా టైప్ చేయండి.'
        : 'Sorry, I could not hear that voice note clearly 🙏 Please send it again or type your order.',
      buttons: buttonsForDraftStage(draft, products),
      engine: 'system',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // ── 1. Location pin drop (with free OpenStreetMap reverse geocoding!) ────
  if (input.messageType === 'location' && input.location) {
    let resolvedLabel = input.location.label || '';
    if (!isMeaningfulAreaLabel(resolvedLabel)) {
      const geocoded = await reverseGeocodeArea(input.location.lat, input.location.lng);
      resolvedLabel = geocoded || `Pin (${input.location.lat.toFixed(4)}, ${input.location.lng.toFixed(4)})`;
    }
    draft = stampDraft({
      ...draft,
      deliveryArea: resolvedLabel,
      deliveryAddress: resolvedLabel,
      deliveryLat: input.location.lat,
      deliveryLng: input.location.lng,
    });
    if (draft.items && draft.items.length > 0) {
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: isTelugu(draft)
          ? `📍 లొకేషన్ సేవ్ అయింది: *${escapeWaText(resolvedLabel)}*`
          : `📍 Delivery location saved: *${escapeWaText(resolvedLabel)}*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? `📍 డెలివరీ లొకేషన్ సేవ్ అయింది: *${escapeWaText(resolvedLabel)}*.\n\nకింది *బియ్యం రేట్లు* నొక్కి ఆర్డర్ ప్రారంభించండి!`
        : `📍 Delivery location saved: *${escapeWaText(resolvedLabel)}*.\n\nTap *Rice Rates* below to pick your bags!`,
      buttons: homeButtons(false, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // ── 2. Interactive button & list-menu handlers (instant, zero ambiguity!) ─
  if (input.buttonId === 'cancel_draft' || /^(cancel|reset|stop|vaddu)\b/i.test(lower)) {
    const preservedLang = draft.lang;
    await repo.setDraft(tenant.id, customer.phone, preservedLang ? { lang: preservedLang } : {});
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => samePhoneDigits(o.customerPhone, customer.phone));
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content:
        preservedLang === 'te'
          ? 'ఆర్డర్ రద్దు చేయబడింది. కొత్త ఆర్డర్ కోసం *బియ్యం రేట్లు* నొక్కండి!'
          : 'Order cleared. Tap *Rice Rates* anytime to start a fresh order!',
      buttons: homeButtons(hasPrev, preservedLang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Explicit Help handler (never a dead end!)
  if (/^\s*(help|sahayam|support|సహాయం)\s*[?!.]*\s*$/i.test(lower)) {
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => samePhoneDigits(o.customerPhone, customer.phone));
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? `🌾 *${tenant.name} — సహాయం*\n• *బియ్యం రేట్లు* — ధరలు & స్టాక్ చూడటానికి\n• *నా ఆర్డర్లు* — ఆర్డర్ స్థితి & బిల్ PDF\n• *ఓనర్ సహాయం* — నేరుగా మాట్లాడటానికి\n• English కోసం *"English"* అని టైప్ చేయండి.`
        : `🌾 *${tenant.name} — Quick Help*\n• *Rice Rates* — live photos, prices & stock\n• *My Orders* — delivery status, driver phone & bill PDF\n• *Talk to Owner* — callback or custom bulk orders\n• Voice notes in Telugu, Hindi & English work too!\n• Type *"Telugu"* anytime for తెలుగు.`,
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

  if (
    input.buttonId === 'lang_te' ||
    input.buttonId === 'lang_en' ||
    /^\s*(telugu|తెలుగు|english|ఇంగ్లీష్)\s*$/i.test(lower)
  ) {
    const nextLang: 'en' | 'te' =
      input.buttonId === 'lang_en' || /^\s*(english|ఇంగ్లీష్)\s*$/i.test(lower) ? 'en' : 'te';
    draft = stampDraft({ ...draft, lang: nextLang });
    await repo.setDraft(tenant.id, customer.phone, draft);
    const allOrders = await repo.listOrders(tenant.id);
    const hasPrev = allOrders.some((o) => samePhoneDigits(o.customerPhone, customer.phone));
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getWelcomeBannerUrl(),
      content:
        nextLang === 'te'
          ? `నమస్కారం! 🙏 *${tenant.name}*\nతాజాగా మిల్లింగ్ చేసిన బియ్యం ${tenant.city} అంతటా డెలివరీ.\n\n*${tenant.freeDeliveryMinBags}+ బస్తాలకు ఫ్రీ డెలివరీ!*`
          : `Language set to *English*! 🌾\nFresh milled rice delivered across ${tenant.city}.\n\nFree delivery on *${tenant.freeDeliveryMinBags}+ bags*.`,
      footer:
        nextLang === 'te'
          ? `English కోసం "English" · సహాయానికి "Help"`
          : `Reply "Telugu" for తెలుగు · "Help" anytime`,
      buttons: welcomeButtons(hasPrev, nextLang),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Option 2 Express Repeat Checkout: Use Saved Address / New Location
  if (input.buttonId === 'use_saved_area') {
    const allOrders = await repo.listOrders(tenant.id);
    const savedOrder = allOrders.find(
      (o) =>
        samePhoneDigits(o.customerPhone, customer.phone) &&
        o.deliveryLat != null &&
        o.deliveryLng != null &&
        isMeaningfulAreaLabel(o.deliveryArea)
    );
    if (savedOrder) {
      draft = stampDraft({
        ...draft,
        deliveryArea: savedOrder.deliveryArea!,
        deliveryAddress: savedOrder.deliveryAddress || savedOrder.deliveryArea!,
        deliveryLat: savedOrder.deliveryLat!,
        deliveryLng: savedOrder.deliveryLng!,
      });
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: isTelugu(draft)
          ? `📍 సేవ్ చేసిన చిరునామా ఉపయోగించబడింది: *${savedOrder.deliveryArea}*`
          : `📍 Using saved address: *${savedOrder.deliveryArea}*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId === 'new_area') {
    draft = stampDraft({
      ...draft,
      deliveryArea: undefined,
      deliveryAddress: undefined,
      deliveryLat: undefined,
      deliveryLng: undefined,
      stage: 'awaiting_area',
    });
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? 'కొత్త డెలివరీ లొకేషన్ షేర్ చేయండి — లేదా మీ ఏరియా & ల్యాండ్‌మార్క్ టైప్ చేయండి.'
        : 'Share your new delivery location below — or type your area & landmark.',
      requestLocation: true,
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Re-send latest approved PDF Bill (and UPI QR if unpaid UPI)
  if (
    input.buttonId === 'cmd_last_bill' ||
    /^\s*(bill|invoice|pdf|receipt|get bill|my bill|బిల్|రసీదు)\s*[?!.]*\s*$/i.test(lower)
  ) {
    const allOrders = await repo.listOrders(tenant.id);
    const billOrder = allOrders.find(
      (o) => samePhoneDigits(o.customerPhone, customer.phone) && o.status !== 'awaiting_approval' && o.status !== 'rejected'
    );
    if (!billOrder) {
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        content: isTelugu(draft)
          ? 'ఇంకా అప్రూవ్ అయిన బిల్ లేదు. ఆర్డర్ అప్రూవ్ అయ్యాక ఇక్కడ PDF బిల్ వస్తుంది.'
          : 'No approved bill available yet. Your PDF bill will appear here once an order is approved.',
        buttons: homeButtons(false, draft.lang || 'en'),
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    const viewToken = signOrderToken(billOrder.id, tenant.id, 'view');
    const invoiceUrl = `/api/orders/${billOrder.id}/invoice?tenantId=${encodeURIComponent(tenant.id)}&token=${viewToken}`;
    const qrImageUrl = `/api/orders/${billOrder.id}/qr.png?tenantId=${encodeURIComponent(tenant.id)}&token=${viewToken}`;
    const billCaption = `📄 *Bill #${billOrder.orderNumber}* — ₹${billOrder.totalAmount.toLocaleString('en-IN')} (${billOrder.paymentMethod === 'upi' ? 'UPI' : 'Cash on Delivery'}, ${billOrder.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'})`;
    const saved = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: billCaption,
      messageType: 'document',
      meta: {
        engine: 'system',
        orderId: billOrder.id,
        orderNumber: billOrder.orderNumber,
        invoiceUrl,
        invoiceFilename: `${billOrder.orderNumber}-bill.pdf`,
        ...(billOrder.paymentMethod === 'upi' && billOrder.paymentStatus === 'unpaid' ? { qrImageUrl } : {}),
      },
    });
    if (input.sourceChannel === 'whatsapp') {
      await sendWhatsAppCloudMessage({
        to: customer.phone,
        body: billCaption,
        documentUrl: `${appConfig.appUrl}${invoiceUrl}`,
        documentFilename: `${billOrder.orderNumber}-bill.pdf`,
      });
      if (billOrder.paymentMethod === 'upi' && billOrder.paymentStatus === 'unpaid') {
        await sendWhatsAppCloudMessage({
          to: customer.phone,
          imageUrl: `${appConfig.appUrl}${qrImageUrl}`,
          body: `Scan to pay *₹${billOrder.totalAmount.toLocaleString('en-IN')}* for *#${billOrder.orderNumber}*\nUPI: ${tenant.upiId}`,
        });
      }
    }
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [saved], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'cmd_reorder') {
    const allOrders = await repo.listOrders(tenant.id);
    const lastOrder = allOrders.find((o) => samePhoneDigits(o.customerPhone, customer.phone));
    if (lastOrder && lastOrder.items.length > 0) {
      const validItems = lastOrder.items
        .filter((i) => products.some((p) => p.id === i.productId && p.isActive && p.stockQty > 0))
        .map((i) => ({ productId: i.productId, qty: i.qty }));
      if (validItems.length > 0) {
        const hasRealPin = isMeaningfulAreaLabel(lastOrder.deliveryArea);
        draft = stampDraft({
          ...draft,
          items: validItems,
          deliveryArea: hasRealPin ? lastOrder.deliveryArea! : undefined,
          deliveryLat: hasRealPin ? lastOrder.deliveryLat ?? undefined : undefined,
          deliveryLng: hasRealPin ? lastOrder.deliveryLng ?? undefined : undefined,
          paymentMethod: lastOrder.paymentMethod,
        });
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
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? 'ఇంకా గత ఆర్డర్లు లేవు. *బియ్యం రేట్లు* నొక్కి ఆర్డర్ చేయండి!'
        : 'No previous in-stock order found. Tap *Rice Rates* to place a fresh order!',
      buttons: homeButtons(false, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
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
      meta: { engine: 'system', imageUrl: posterPath },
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

  // Human handover ("Talk to Owner" button or callback/complaint/discount request)
  // NEVER show "Talk to Owner" button inside the confirmation reply!
  if (
    input.buttonId === 'cmd_owner' ||
    /(talk to owner|call me|owner phone|owner number|complaint|manager|speak to|discount|human|agent|support|refund|damaged|wrong item|missing bag|మాట్లాడాలి|కాల్ చేయండి)/i.test(
      lower
    )
  ) {
    const allOrders = await repo.listOrders(tenant.id);
    const lastOrder = allOrders.find((o) => samePhoneDigits(o.customerPhone, customer.phone));
    const contextLine = lastOrder
      ? `\nLast Order: #${lastOrder.orderNumber} (${lastOrder.status.replace(/_/g, ' ')}, ₹${lastOrder.totalAmount.toLocaleString('en-IN')})`
      : '';
    const ownerNotice = `📞 *Customer callback requested*\n${customer.name} (${formatIndianPhone(customer.phone)})${contextLine}${rawText && input.buttonId !== 'cmd_owner' ? `\nMessage: "${rawText.slice(0, 120)}"` : ''}`;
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
    const formattedOwner = formatIndianPhone(tenant.ownerPhone);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? `🙏 *${tenant.ownerName}* గారికి తెలియజేశాము — త్వరలో కాల్ చేస్తారు.\nనేరుగా కాల్ చేయాలంటే: *${formattedOwner}*`
        : `🙏 Notified *${tenant.ownerName}* — they'll reach out shortly.\nOr call directly: *${formattedOwner}*`,
      buttons: ownerDoneButtons(draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [ownerAlert], driverAlerts: [] };
  }

  // Order status check (typo-tolerant: catches "whre is my order", "where my delivery", etc.!)
  if (
    input.buttonId === 'cmd_my_orders' ||
    /(my\s+ord(?:er|r)s?|ord(?:er|r)\s+statu?s?|wh[ea]?r[e]?\s+is\s+my\s+(?:ord(?:er|r)|deliv(?:er|r)y|bags?)|wh[ea]?r[e]?\s+my\s+(?:ord(?:er|r)|deliv(?:er|r)y)|ord(?:er|r)\s+ekkada|deliv(?:er|r)y\s+epp?udu|track\s+(?:my|ord(?:er|r))|ఎక్కడ|ఆర్డర్ స్టేటస్|నా ఆర్డర్లు)/i.test(
      lower
    )
  ) {
    const allOrders = await repo.listOrders(tenant.id);
    const mine = allOrders.filter((o) => samePhoneDigits(o.customerPhone, customer.phone)).slice(0, 3);
    const statusLabel = (st: string) =>
      st
        .replace(/_/g, ' ')
        .replace(/\b\w/g, (ch) => ch.toUpperCase());
    const content =
      mine.length > 0
        ? `📦 *Your Recent Orders*\n\n` +
          mine
            .map((o) => {
              const itemsShort = o.items
                .map((i) => `${i.qty}× ${cleanProductDisplayName(i.productName, i.unitLabel)}`)
                .join(', ');
              const payLabel = `${o.paymentMethod === 'upi' ? 'UPI' : 'COD'} · ${o.paymentStatus === 'paid' ? 'Paid' : 'Unpaid'}`;
              const driverLine =
                o.status === 'out_for_delivery' && tenant.driverPhone
                  ? `\n  🚚 ${cleanDriverLabel(tenant.driverName)} · ${formatIndianPhone(tenant.driverPhone)}`
                  : '';
              const areaLine = isMeaningfulAreaLabel(o.deliveryArea) ? ` · ${o.deliveryArea}` : '';
              return `• *#${o.orderNumber}* — ₹${o.totalAmount.toLocaleString('en-IN')}\n  ${itemsShort}${areaLine}\n  ${statusLabel(o.status)} · ${payLabel}${driverLine}`;
            })
            .join('\n\n')
        : isTelugu(draft)
          ? 'ఇంకా ఆర్డర్లు లేవు. మీ మొదటి ఆర్డర్ కోసం *బియ్యం రేట్లు* నొక్కండి!'
          : 'You have no orders yet. Tap *Rice Rates* to place your first order!';
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content,
      buttons: myOrdersButtons(mine.length > 0, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'cmd_change_qty') {
    const firstId = draft.items?.[0]?.productId || draft.pendingProductId;
    const p = products.find((x) => x.id === firstId) || products[0];
    if (p) {
      draft = stampDraft({ ...draft, pendingProductId: p.id, stage: 'awaiting_qty' });
      await repo.setDraft(tenant.id, customer.phone, draft);
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        content: isTelugu(draft)
          ? `*${cleanProductDisplayName(p.name, p.unitLabel)}* ఎన్ని బస్తాలు కావాలి?\nరిటైల్ ₹${p.retailPrice.toLocaleString('en-IN')} · హోల్‌సేల్ (${p.wholesaleMinQty}+): ₹${p.wholesalePrice.toLocaleString('en-IN')}`
          : `How many bags of *${cleanProductDisplayName(p.name, p.unitLabel)}*?\nRetail ₹${p.retailPrice.toLocaleString('en-IN')} · Wholesale (${p.wholesaleMinQty}+): ₹${p.wholesalePrice.toLocaleString('en-IN')}`,
        buttons: qtyButtons(draft.lang || 'en', p),
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId?.startsWith('pick_')) {
    const pid = input.buttonId.replace('pick_', '');
    const p = products.find((x) => x.id === pid && x.isActive && x.stockQty > 0);
    if (p) {
      if (draft.pendingQty && draft.pendingQty > 0) {
        const qty = Math.min(draft.pendingQty, p.stockQty);
        const nextItems = [...(draft.items || [])];
        const idx = nextItems.findIndex((i) => i.productId === p.id);
        if (idx >= 0) nextItems[idx] = { productId: p.id, qty };
        else nextItems.push({ productId: p.id, qty });
        draft = stampDraft({ ...draft, items: nextItems, pendingProductId: undefined, pendingQty: undefined });
        const { reply } = await advanceCartReply({
          tenant,
          products,
          phone: customer.phone,
          draft,
          prefix: `✅ Added ${qty}× *${cleanProductDisplayName(p.name, p.unitLabel)}*`,
          engine: 'local-engine',
          sourceChannel: input.sourceChannel,
        });
        return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
      }
      draft = stampDraft({ ...draft, pendingProductId: p.id, stage: 'awaiting_qty' });
      await repo.setDraft(tenant.id, customer.phone, draft);
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        headerImageUrl: getProductImageUrl(p),
        content: isTelugu(draft)
          ? `*${cleanProductDisplayName(p.name, p.unitLabel)}*\nరిటైల్ ₹${p.retailPrice.toLocaleString('en-IN')} · హోల్‌సేల్ (${p.wholesaleMinQty}+) ₹${p.wholesalePrice.toLocaleString('en-IN')}\nస్టాక్: ${p.stockQty}\n\nఎన్ని బస్తాలు కావాలి?`
          : `*${cleanProductDisplayName(p.name, p.unitLabel)}*\nRetail ₹${p.retailPrice.toLocaleString('en-IN')} · Wholesale (${p.wholesaleMinQty}+) ₹${p.wholesalePrice.toLocaleString('en-IN')}\n${p.stockQty} bags in stock\n\nHow many bags would you like?`,
        buttons: qtyButtons(draft.lang || 'en', p),
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  if (input.buttonId?.startsWith('qty_')) {
    const qtyRaw = Number(input.buttonId.replace('qty_', '')) || 1;
    const targetId = draft.pendingProductId || draft.items?.[0]?.productId || products[0]?.id;
    const p = products.find((x) => x.id === targetId && x.stockQty > 0);
    if (p) {
      const qty = Math.min(qtyRaw, p.stockQty);
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === p.id);
      if (idx >= 0) nextItems[idx] = { productId: p.id, qty };
      else nextItems.push({ productId: p.id, qty });
      draft = stampDraft({ ...draft, items: nextItems, pendingProductId: undefined, pendingQty: undefined });
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `✅ Added ${qty}× *${cleanProductDisplayName(p.name, p.unitLabel)}*`,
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
      const itemsToOrder = draft.items;
      const preservedLang = draft.lang;
      // Clear draft BEFORE submitting to prevent double-submit on rapid double-tap
      await repo.setDraft(tenant.id, customer.phone, preservedLang ? { lang: preservedLang } : {});

      const res = await submitOrderAndAlertOwner({
        tenant,
        customer,
        items: itemsToOrder,
        paymentMethod,
        deliveryArea: draft.deliveryArea || customer.area,
        deliveryAddress: draft.deliveryAddress || customer.address,
        deliveryLat: draft.deliveryLat ?? customer.lat,
        deliveryLng: draft.deliveryLng ?? customer.lng,
        notes: resolvedVoiceTranscript ? 'Ordered via voice note' : null,
        sourceChannel: input.sourceChannel,
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [res.customerReply],
        ownerAlerts: [res.ownerAlert],
        driverAlerts: [],
        order: res.order,
      };
    }
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      content: isTelugu(draft)
        ? 'మీ కార్ట్ ఖాళీగా ఉంది లేదా ఆర్డర్ ఇప్పటికే పంపబడింది. *నా ఆర్డర్లు* లేదా *బియ్యం రేట్లు* నొక్కండి.'
        : 'Your cart is empty or this order was already submitted. Check *My Orders* or tap *Rice Rates*!',
      buttons: homeButtons(true, draft.lang || 'en'),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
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
    if (!draft.deliveryArea && draft.deliveryLat == null) {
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
    const itemsToOrder = draft.items;
    const preservedLang = draft.lang;
    await repo.setDraft(tenant.id, customer.phone, preservedLang ? { lang: preservedLang } : {});
    const res = await submitOrderAndAlertOwner({
      tenant,
      customer,
      items: itemsToOrder,
      paymentMethod: draft.paymentMethod,
      deliveryArea: draft.deliveryArea || customer.area,
      deliveryAddress: draft.deliveryAddress || customer.address,
      deliveryLat: draft.deliveryLat ?? customer.lat,
      deliveryLng: draft.deliveryLng ?? customer.lng,
      notes: resolvedVoiceTranscript ? 'Ordered via voice note' : null,
      sourceChannel: input.sourceChannel,
    });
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
    const qtyToUse = explicitQty || draft.pendingQty;
    if (qtyToUse) {
      const clampedQty = Math.min(qtyToUse, matchedProduct.stockQty);
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === matchedProduct.id);
      if (idx >= 0) nextItems[idx] = { productId: matchedProduct.id, qty: clampedQty };
      else nextItems.push({ productId: matchedProduct.id, qty: clampedQty });
      draft = stampDraft({
        ...draft,
        items: nextItems,
        pendingProductId: undefined,
        pendingQty: undefined,
        ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
        ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
      });
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `${resolvedVoiceTranscript ? `🎙️ _"${escapeWaText(resolvedVoiceTranscript)}"_\n` : ''}✅ Added ${clampedQty}× *${cleanProductDisplayName(matchedProduct.name, matchedProduct.unitLabel)}*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }

    // Product mentioned WITHOUT qty → ask qty clearly!
    draft = stampDraft({
      ...draft,
      pendingProductId: matchedProduct.id,
      stage: 'awaiting_qty',
      ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
      ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
    });
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getProductImageUrl(matchedProduct),
      content: isTelugu(draft)
        ? `*${cleanProductDisplayName(matchedProduct.name, matchedProduct.unitLabel)}*\nరిటైల్ ₹${matchedProduct.retailPrice.toLocaleString('en-IN')} · హోల్‌సేల్ (${matchedProduct.wholesaleMinQty}+) ₹${matchedProduct.wholesalePrice.toLocaleString('en-IN')}\nస్టాక్: ${matchedProduct.stockQty}\n\nఎన్ని బస్తాలు కావాలి?`
        : `*${cleanProductDisplayName(matchedProduct.name, matchedProduct.unitLabel)}*\nRetail ₹${matchedProduct.retailPrice.toLocaleString('en-IN')} · Wholesale (${matchedProduct.wholesaleMinQty}+) ₹${matchedProduct.wholesalePrice.toLocaleString('en-IN')}\n${matchedProduct.stockQty} bags in stock\n\nHow many bags would you like?`,
      buttons: qtyButtons(draft.lang || 'en', matchedProduct),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3d. Quantity reply ("Nak 2 bags kavali" or "2") when pendingProductId or single cart item exists!
  if (explicitQty && (draft.pendingProductId || draft.stage === 'awaiting_qty')) {
    const pid = draft.pendingProductId || draft.items?.[0]?.productId || products[0]?.id;
    const p = products.find((x) => x.id === pid && x.isActive && x.stockQty > 0);
    if (p) {
      const clampedQty = Math.min(explicitQty, p.stockQty);
      const nextItems = [...(draft.items || [])];
      const idx = nextItems.findIndex((i) => i.productId === p.id);
      if (idx >= 0) nextItems[idx] = { productId: p.id, qty: clampedQty };
      else nextItems.push({ productId: p.id, qty: clampedQty });
      draft = stampDraft({
        ...draft,
        items: nextItems,
        pendingProductId: undefined,
        pendingQty: undefined,
        ...(detectedArea ? { deliveryArea: detectedArea.label, deliveryLat: detectedArea.lat, deliveryLng: detectedArea.lng } : {}),
        ...(detectedPayment ? { paymentMethod: detectedPayment } : {}),
      });
      const { reply } = await advanceCartReply({
        tenant,
        products,
        phone: customer.phone,
        draft,
        prefix: `✅ Added ${clampedQty}× *${cleanProductDisplayName(p.name, p.unitLabel)}*`,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
  }

  // 3e. Quantity without knowing variety yet ("2 bags kavali") -> show List Menu!
  if (explicitQty && !draft.items?.length && !draft.pendingProductId) {
    draft = stampDraft({ ...draft, pendingQty: explicitQty });
    await repo.setDraft(tenant.id, customer.phone, draft);
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      header: isTelugu(draft)
        ? `${explicitQty} బస్తాలకు ఏ బియ్యం?`
        : `Which rice for ${explicitQty} bag${explicitQty > 1 ? 's' : ''}?`,
      content: isTelugu(draft)
        ? `*${explicitQty} బస్తాలు* గుర్తించాము! కింది *Choose Rice* నొక్కి బియ్యం ఎంచుకోండి:`
        : `Got it — *${explicitQty} bag${explicitQty > 1 ? 's' : ''}*! Tap *Choose Rice* below to pick your variety:`,
      listMenu: buildCatalogListMenu(products),
      engine: 'local-engine',
      sourceChannel: input.sourceChannel,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3f. Delivery area reply — reject vague single words and skip non-address phrases!
  const looksLikeNonAddress =
    /[?]/.test(rawText) ||
    /\b(rate|rates|price|hi|hello|best|sugar|diabet|help|why|when|how|tomorrow|evening|morning|free delivery|timing|time|open|close|undha|unda|epudu|eppudu|card|upi|cod|pay|order)\b/i.test(
      lower
    );
  if (
    (detectedArea || draft.stage === 'awaiting_area') &&
    draft.items &&
    draft.items.length > 0 &&
    rawText.length >= 3 &&
    rawText.length <= 100 &&
    !looksLikeNonAddress
  ) {
    if (isVagueLocation(rawText)) {
      const reply = await sendAndStoreReply({
        tenant,
        toPhone: customer.phone,
        content: isTelugu(draft)
          ? `*"${escapeWaText(rawText)}"* చాలా సాధారణంగా ఉంది 📍\n\nకింది *Send location* బటన్ నొక్కి మీ లొకేషన్ షేర్ చేయండి (లేదా పూర్తి ఏరియా + ల్యాండ్‌మార్క్ టైప్ చేయండి).`
          : `*"${escapeWaText(rawText)}"* is too broad for delivery 📍\n\nTap *Send location* below — or type your area + landmark (e.g. _KPHB Phase 3, Near Metro_).`,
        requestLocation: true,
        engine: 'local-engine',
        sourceChannel: input.sourceChannel,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }
    draft = stampDraft({
      ...draft,
      deliveryArea: detectedArea?.label || rawText,
      deliveryAddress: detectedArea?.label || rawText,
      // Clear stale pin coordinates when user types a new area without coords
      deliveryLat: detectedArea?.lat,
      deliveryLng: detectedArea?.lng,
    });
    const { reply } = await advanceCartReply({
      tenant,
      products,
      phone: customer.phone,
      draft,
      prefix: isTelugu(draft)
        ? `📍 డెలివరీ ఏరియా సేవ్ అయింది: *${escapeWaText(draft.deliveryArea || rawText)}*`
        : `📍 Delivery area saved: *${escapeWaText(draft.deliveryArea || rawText)}*`,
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
    const hasPrev = allOrders.some((o) => samePhoneDigits(o.customerPhone, customer.phone));
    const lang = draft.lang || 'en';
    const cartNote =
      draft.items && draft.items.length > 0
        ? lang === 'te'
          ? `\n\n🛒 మీ కార్ట్‌లో ${draft.items.reduce((s, i) => s + i.qty, 0)} బస్తాలు ఉన్నాయి.`
          : `\n\n🛒 You have ${draft.items.reduce((s, i) => s + i.qty, 0)} bag(s) in your cart.`
        : '';
    const reply = await sendAndStoreReply({
      tenant,
      toPhone: customer.phone,
      headerImageUrl: getWelcomeBannerUrl(),
      content:
        lang === 'te'
          ? `నమస్కారం! 🙏 *${tenant.name}*\nతాజా బియ్యం బస్తాలు నేరుగా మీ ఇంటి వద్దకే.\n*${tenant.freeDeliveryMinBags}+ బస్తాలకు ఫ్రీ డెలివరీ!*${cartNote}`
          : `*${tenant.name}*\nFresh milled rice delivered across ${tenant.city}.${cartNote}`,
      footer:
        lang === 'te'
          ? `English కోసం "English" · సహాయానికి "Help"`
          : `Free delivery ${tenant.freeDeliveryMinBags}+ bags · "Telugu" / "Help"`,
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
      ? isTelugu(draft)
        ? `మీ ప్రస్తుత కార్ట్:\n\n${formatCartBlock(tenant, products, draft)}\n\nకొనసాగడానికి కింది బటన్ నొక్కండి:`
        : `Here's your current cart:\n\n${formatCartBlock(tenant, products, draft)}\n\nTap a button below to continue:`
      : isTelugu(draft)
        ? `ధరలు చూడటానికి *బియ్యం రేట్లు* నొక్కండి లేదా *"2 bags Sona Masoori 25kg Uppal"* అని టైప్ చేయండి.`
        : `Tap *Rice Rates* to browse, or type like *"2 bags Sona Masoori 25kg Uppal"*.`,
    buttons: buttonsForDraftStage(draft, products),
    engine: 'local-engine',
    sourceChannel: input.sourceChannel,
  });
  return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
}
