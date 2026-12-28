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
  PaymentMethod,
  Product,
  Tenant,
} from './types';

function matchProductInText(text: string, products: Product[]): Product | null {
  const lower = text.toLowerCase();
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

function parseQuantity(text: string): number {
  const m1 = text.match(/(\d+)\s*(?:bags?|bag|బాగ్స్?|బస్తాలు?|బస్తా|basta|pack|qty)/i);
  if (m1) return Math.min(200, Math.max(1, Number(m1[1])));

  // Avoid confusing 25kg / 50kg / 10kg / price numbers with quantity
  const stripped = text
    .replace(/\b(10|25|50)\s*kg\b/gi, '')
    .replace(/\b(?:rs\.?|inr|₹)?\s*\d{3,5}\b/gi, '');
  const m2 = stripped.match(/\b([1-9]\d?)\b/);
  if (m2) return Math.min(200, Math.max(1, Number(m2[1])));
  return 1;
}

function detectHyderabadArea(text: string): (typeof HYDERABAD_LOCATIONS)[number] | null {
  const lower = text.toLowerCase();
  const hints: Record<string, string> = {
    kukatpally: 'Kukatpally',
    kphb: 'Kukatpally',
    miyapur: 'Miyapur',
    madhapur: 'Madhapur',
    hitec: 'Madhapur',
    banjara: 'Banjara Hills',
    secunderabad: 'Secunderabad',
    begumpet: 'Secunderabad',
    'lb nagar': 'LB Nagar',
    lbnagar: 'LB Nagar',
    ameerpet: 'Ameerpet',
    gachibowli: 'Gachibowli',
  };
  for (const [key, target] of Object.entries(hints)) {
    if (lower.includes(key)) {
      return HYDERABAD_LOCATIONS.find((l) => l.label.includes(target)) || null;
    }
  }
  return null;
}

function detectPaymentMethod(text: string): PaymentMethod | undefined {
  const lower = text.toLowerCase();
  if (/\b(cod|cash|cash on delivery|డెలివరీ)\b/i.test(lower)) return 'cod';
  if (/\b(upi|gpay|phonepe|paytm|online|qr)\b/i.test(lower)) return 'upi';
  return undefined;
}

function formatDraftQuoteMessage(
  tenant: Tenant,
  products: Product[],
  draft: ConversationDraft
): { text: string; hasLocation: boolean } {
  const quote = calculateQuote(tenant, products, draft.items || []);
  const lines = quote.lines.map(
    (l) =>
      `• ${l.qty}× *${l.product.name}* (${l.product.unitLabel})\n  ₹${l.unitPrice}/bag [${l.pricingTier.toUpperCase()}] = *₹${l.lineTotal.toLocaleString('en-IN')}*`
  );
  const hasLocation = Boolean(draft.deliveryArea || draft.deliveryLat);
  const text = [
    '🧾 *Order Summary*',
    '',
    ...lines,
    '',
    `Subtotal: ₹${quote.subtotal.toLocaleString('en-IN')}`,
    `Delivery: ${quote.deliveryNote}`,
    `*Estimated Total: ₹${quote.totalAmount.toLocaleString('en-IN')}*`,
    `Payment: ${(draft.paymentMethod || 'upi').toUpperCase()}`,
    hasLocation
      ? `📍 Location: *${draft.deliveryArea || 'Pin received'}*`
      : '📍 _Tip: Drop a Hyderabad location pin or tell your area (e.g. Kukatpally)._',
    '',
    'Tap *Confirm Order* to send this to the owner for approval!',
  ].join('\n');
  return { text, hasLocation };
}

async function handleOwnerMessage(
  tenant: Tenant,
  input: InboundMessageInput
): Promise<InboundProcessResult> {
  const started = Date.now();
  const text = (input.voiceTranscript || input.text || '').trim();
  const lower = text.toLowerCase();
  const replies: ChatMessage[] = [];
  const customerAlerts: ChatMessage[] = [];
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

  // 1. Direct interactive button actions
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
      const msg = await repo.addMessage(tenant.id, {
        phone: tenant.ownerPhone,
        role: 'agent',
        direction: 'outbound',
        content: `🚚 *#${res.order.orderNumber}* marked Out for Delivery!${res.driverMessage ? ` Alert sent to ${tenant.driverName || 'driver'}.` : ''}`,
        messageType: 'text',
        meta: { engine: 'system', orderId: res.order.id },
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
      const msg = await repo.addMessage(tenant.id, {
        phone: tenant.ownerPhone,
        role: 'agent',
        direction: 'outbound',
        content: `✅ *#${ord.orderNumber}* marked *PAID* (₹${ord.totalAmount.toLocaleString('en-IN')}). Customer thanked on WhatsApp.`,
        messageType: 'text',
        meta: { engine: 'system', orderId: ord.id },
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

  // 2. Owner command: update stock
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
      const msg = await repo.addMessage(tenant.id, {
        phone: tenant.ownerPhone,
        role: 'agent',
        direction: 'outbound',
        content: `✅ Stock updated for *${product.name} (${product.unitLabel})*: *${newStock} bags*.`,
        messageType: 'text',
        meta: { engine: 'local-engine' },
      });
      return {
        latencyMs: Date.now() - started,
        engine: 'local-engine',
        replies: [msg],
        ownerAlerts: [],
        driverAlerts: [],
      };
    }
    const low = products.filter((p) => p.stockQty <= tenant.lowStockLimit);
    const content =
      low.length > 0
        ? `⚠️ *Low Stock Alert* (≤ ${tenant.lowStockLimit} bags):\n` +
          low.map((p) => `• *${p.name}* (${p.unitLabel}): ${p.stockQty} left`).join('\n')
        : '✅ All rice varieties are comfortably stocked!';
    const msg = await repo.addMessage(tenant.id, {
      phone: tenant.ownerPhone,
      role: 'agent',
      direction: 'outbound',
      content,
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts: [] };
  }

  // 3. Owner command: update daily price (e.g., "Sona Masoori 25kg 1480 chey")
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
    const msg = await repo.addMessage(tenant.id, {
      phone: tenant.ownerPhone,
      role: 'agent',
      direction: 'outbound',
      content: `✅ Daily rate updated!\n*${matchedProduct.name}* (${matchedProduct.unitLabel})\nRetail: *₹${updated?.retailPrice}*  |  Wholesale: *₹${updated?.wholesalePrice}*\n\nCustomers will now see the new rate immediately.`,
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts: [] };
  }

  // 4. Owner summary / pending payments / today orders
  if (/(today|summary|orders|pending|payment|report|hisab|entha|list)/i.test(lower)) {
    const msg = await repo.addMessage(tenant.id, {
      phone: tenant.ownerPhone,
      role: 'agent',
      direction: 'outbound',
      content: buildOwnerSummaryText(tenant, orders, products),
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [msg], ownerAlerts: [], driverAlerts: [] };
  }

  // 5. Fallback owner help
  const help = await repo.addMessage(tenant.id, {
    phone: tenant.ownerPhone,
    role: 'agent',
    direction: 'outbound',
    content: [
      `Hi ${tenant.ownerName}! Try any owner command:`,
      '• *Sona Masoori 25kg 1490 chey* (updates rate)',
      '• *Basmati stock 50* (updates stock)',
      '• *today orders* (live summary)',
      '• *low stock* (alert check)',
    ].join('\n'),
    messageType: 'text',
    meta: { engine: 'local-engine' },
  });
  replies.push(help);
  void customerAlerts;
  return { latencyMs: Date.now() - started, engine: 'local-engine', replies, ownerAlerts: [], driverAlerts };
}

async function runGeminiCustomerAgent(
  tenant: Tenant,
  customerPhone: string,
  customerName: string | undefined,
  text: string,
  input: InboundMessageInput
): Promise<{ replyText: string; order?: InboundProcessResult['order']; ownerAlerts: ChatMessage[] } | null> {
  if (!isGeminiConfigured()) return null;

  try {
    const products = await repo.listProducts(tenant.id);
    const customer = await repo.findOrCreateCustomer(tenant.id, {
      phone: customerPhone,
      name: customerName,
    });
    const draft = await repo.getDraft(tenant.id, customerPhone);
    const ownerAlerts: ChatMessage[] = [];
    let createdOrder: InboundProcessResult['order'];

    const google = createGoogle({ apiKey: appConfig.geminiApiKey });

    const agent = new ToolLoopAgent({
      model: google(appConfig.geminiModel),
      stopWhen: isStepCount(3),
      providerOptions: {
        google: {
          thinkingConfig: {
            thinkingBudget: 0,
          },
        },
      },
      instructions: `${tenant.systemPrompt}\n\nBusiness: ${tenant.name} (${tenant.city}). Free delivery at ${tenant.freeDeliveryMinBags}+ bags (default fee ₹${tenant.defaultDeliveryFee}).\nCurrent catalog (ALREADY UP TO DATE — do NOT call any tool just to read prices/rates!):\n${products
        .filter((p) => p.isActive)
        .map(
          (p) =>
            `- id=${p.id} | ${p.name} (${p.unitLabel}) | Retail ₹${p.retailPrice} | Wholesale(${p.wholesaleMinQty}+) ₹${p.wholesalePrice} | Stock ${p.stockQty}`
        )
        .join('\n')}\nCurrent draft cart: ${JSON.stringify(draft)}.\nReply concisely (2–4 short lines max, crisp WhatsApp style, mirror user's language: Telugu, Tenglish, Hindi, or English). Only call save_order_draft when the buyer wants to order specific bags, and submit_order when they confirm.`,
      tools: {
        get_catalog: tool({
          description: 'Get the latest product catalog and prices',
          inputSchema: z.object({}),
          execute: async () => ({
            products: await repo.listProducts(tenant.id),
          }),
        }),
        save_order_draft: tool({
          description: 'Save or update the customer cart draft with items, area, or payment method',
          inputSchema: z.object({
            items: z
              .array(z.object({ productId: z.string(), qty: z.number().int().positive() }))
              .optional(),
            deliveryArea: z.string().optional(),
            paymentMethod: z.enum(['upi', 'cod']).optional(),
          }),
          execute: async (args) => {
            const current = await repo.getDraft(tenant.id, customerPhone);
            const next: ConversationDraft = {
              ...current,
              ...(args.items ? { items: args.items } : {}),
              ...(args.deliveryArea ? { deliveryArea: args.deliveryArea } : {}),
              ...(args.paymentMethod ? { paymentMethod: args.paymentMethod } : {}),
              awaitingConfirmation: true,
            };
            await repo.setDraft(tenant.id, customerPhone, next);
            const freshProducts = await repo.listProducts(tenant.id);
            return calculateQuote(tenant, freshProducts, next.items || []);
          },
        }),
        submit_order: tool({
          description: 'Submit the confirmed order for owner approval',
          inputSchema: z.object({
            paymentMethod: z.enum(['upi', 'cod']).default('upi'),
          }),
          execute: async ({ paymentMethod }) => {
            const current = await repo.getDraft(tenant.id, customerPhone);
            if (!current.items || current.items.length === 0) {
              return { error: 'Draft cart is empty' };
            }
            const res = await submitOrderAndAlertOwner({
              tenant,
              customer,
              items: current.items,
              paymentMethod: current.paymentMethod || paymentMethod,
              deliveryArea: current.deliveryArea,
              deliveryAddress: current.deliveryAddress,
              deliveryLat: current.deliveryLat,
              deliveryLng: current.deliveryLng,
              sourceChannel: input.sourceChannel,
            });
            createdOrder = res.order;
            ownerAlerts.push(res.ownerAlert);
            await repo.setDraft(tenant.id, customerPhone, {});
            return {
              orderNumber: res.order.orderNumber,
              totalAmount: res.order.totalAmount,
              status: res.order.status,
            };
          },
        }),
      },
    });

    const promptText = input.voiceTranscript
      ? `[Customer sent a voice note transcribed as]: ${input.voiceTranscript}`
      : text;

    const result = await agent.generate({ prompt: promptText });
    return { replyText: result.text, order: createdOrder, ownerAlerts };
  } catch (err) {
    console.warn('[KaryaFlow] Gemini fallback to local engine:', err instanceof Error ? err.message : err);
    return null;
  }
}

async function runOpenRouterCustomerAgent(
  tenant: Tenant,
  customerPhone: string,
  customerName: string | undefined,
  text: string,
  input: InboundMessageInput
): Promise<{ replyText: string; order?: InboundProcessResult['order']; ownerAlerts: ChatMessage[] } | null> {
  if (!isOpenRouterConfigured()) return null;

  try {
    const products = await repo.listProducts(tenant.id);
    const customer = await repo.findOrCreateCustomer(tenant.id, {
      phone: customerPhone,
      name: customerName,
    });
    const draft = await repo.getDraft(tenant.id, customerPhone);
    const ownerAlerts: ChatMessage[] = [];
    let createdOrder: InboundProcessResult['order'];

    const systemMsg = `${tenant.systemPrompt}\n\nBusiness: ${tenant.name} (${tenant.city}). Free delivery at ${tenant.freeDeliveryMinBags}+ bags (default fee ₹${tenant.defaultDeliveryFee}).\nCurrent catalog:\n${products
      .filter((p) => p.isActive)
      .map(
        (p) =>
          `- id=${p.id} | ${p.name} (${p.unitLabel}) | Retail ₹${p.retailPrice} | Wholesale(${p.wholesaleMinQty}+) ₹${p.wholesalePrice} | Stock ${p.stockQty}`
      )
      .join('\n')}\nCurrent draft cart: ${JSON.stringify(draft)}.\nReply concisely like a friendly WhatsApp message (mirror user's language: Telugu, Tenglish, Hindi, or English). Use tools to quote or submit orders.`;

    const userContent: Array<Record<string, unknown>> = [
      {
        type: 'text',
        text: input.voiceTranscript
          ? `[Voice note transcribed as]: ${input.voiceTranscript}`
          : text || 'Customer sent a voice note.',
      },
    ];
    if (input.audioBase64) {
      const fmt = (input.audioMimeType || 'audio/ogg').includes('mp3')
        ? 'mp3'
        : (input.audioMimeType || '').includes('wav')
          ? 'wav'
          : 'ogg';
      userContent.push({
        type: 'input_audio',
        input_audio: { data: input.audioBase64, format: fmt },
      });
    }

    const orMessages: Array<Record<string, unknown>> = [
      { role: 'system', content: systemMsg },
      { role: 'user', content: input.audioBase64 ? userContent : userContent[0].text },
    ];

    const tools = [
      {
        type: 'function',
        function: {
          name: 'get_catalog',
          description: 'Get the latest product catalog and prices',
          parameters: { type: 'object', properties: {} },
        },
      },
      {
        type: 'function',
        function: {
          name: 'save_order_draft',
          description: 'Save or update the customer cart draft',
          parameters: {
            type: 'object',
            properties: {
              items: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    productId: { type: 'string' },
                    qty: { type: 'integer' },
                  },
                  required: ['productId', 'qty'],
                },
              },
              deliveryArea: { type: 'string' },
              paymentMethod: { type: 'string', enum: ['upi', 'cod'] },
            },
          },
        },
      },
      {
        type: 'function',
        function: {
          name: 'submit_order',
          description: 'Submit the confirmed order for owner approval',
          parameters: {
            type: 'object',
            properties: {
              paymentMethod: { type: 'string', enum: ['upi', 'cod'] },
            },
          },
        },
      },
    ];

    for (let step = 0; step < 4; step++) {
      const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${appConfig.openrouterApiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': appConfig.appUrl,
          'X-Title': 'KaryaFlow WhatsApp Agents',
        },
        body: JSON.stringify({
          model: appConfig.openrouterModel,
          messages: orMessages,
          tools,
        }),
      });
      if (!res.ok) {
        console.warn('[KaryaFlow] OpenRouter HTTP error:', res.status);
        return null;
      }
      const data = (await res.json()) as {
        choices?: Array<{
          message?: {
            role?: string;
            content?: string | null;
            tool_calls?: Array<{
              id: string;
              function: { name: string; arguments: string };
            }>;
          };
        }>;
      };
      const assistantMsg = data.choices?.[0]?.message;
      if (!assistantMsg) return null;

      if (!assistantMsg.tool_calls || assistantMsg.tool_calls.length === 0) {
        return {
          replyText: (assistantMsg.content || '').trim() || 'How can I help with your order today?',
          order: createdOrder,
          ownerAlerts,
        };
      }

      orMessages.push(assistantMsg);
      for (const tc of assistantMsg.tool_calls) {
        let args: Record<string, unknown> = {};
        try {
          args = JSON.parse(tc.function.arguments || '{}') as Record<string, unknown>;
        } catch {
          args = {};
        }
        let toolOutput: unknown = {};
        if (tc.function.name === 'get_catalog') {
          toolOutput = { products: await repo.listProducts(tenant.id) };
        } else if (tc.function.name === 'save_order_draft') {
          const current = await repo.getDraft(tenant.id, customerPhone);
          const next: ConversationDraft = {
            ...current,
            ...(Array.isArray(args.items)
              ? { items: args.items as ConversationDraft['items'] }
              : {}),
            ...(typeof args.deliveryArea === 'string' ? { deliveryArea: args.deliveryArea } : {}),
            ...(args.paymentMethod === 'upi' || args.paymentMethod === 'cod'
              ? { paymentMethod: args.paymentMethod }
              : {}),
            awaitingConfirmation: true,
          };
          await repo.setDraft(tenant.id, customerPhone, next);
          const freshProducts = await repo.listProducts(tenant.id);
          toolOutput = calculateQuote(tenant, freshProducts, next.items || []);
        } else if (tc.function.name === 'submit_order') {
          const current = await repo.getDraft(tenant.id, customerPhone);
          if (!current.items || current.items.length === 0) {
            toolOutput = { error: 'Draft cart is empty' };
          } else {
            const payMode: PaymentMethod =
              args.paymentMethod === 'cod' ? 'cod' : current.paymentMethod || 'upi';
            const submitted = await submitOrderAndAlertOwner({
              tenant,
              customer,
              items: current.items,
              paymentMethod: payMode,
              deliveryArea: current.deliveryArea,
              deliveryAddress: current.deliveryAddress,
              deliveryLat: current.deliveryLat,
              deliveryLng: current.deliveryLng,
              sourceChannel: input.sourceChannel,
            });
            createdOrder = submitted.order;
            ownerAlerts.push(submitted.ownerAlert);
            await repo.setDraft(tenant.id, customerPhone, {});
            toolOutput = {
              orderNumber: submitted.order.orderNumber,
              totalAmount: submitted.order.totalAmount,
              status: submitted.order.status,
            };
          }
        }
        orMessages.push({
          role: 'tool',
          tool_call_id: tc.id,
          content: JSON.stringify(toolOutput),
        });
      }
    }
    return null;
  } catch (err) {
    console.warn('[KaryaFlow] OpenRouter fallback:', err instanceof Error ? err.message : err);
    return null;
  }
}

export async function processInboundMessage(
  input: InboundMessageInput
): Promise<InboundProcessResult> {
  const started = Date.now();
  const tenant = await repo.getTenant(input.tenantId);
  if (!tenant) throw new Error(`Tenant not found: ${input.tenantId}`);

  // Route Owner messages to Owner Desk workflow
  if (input.fromPhone === tenant.ownerPhone) {
    return handleOwnerMessage(tenant, input);
  }

  const products = await repo.listProducts(tenant.id);
  const customer = await repo.findOrCreateCustomer(tenant.id, {
    phone: input.fromPhone,
    name: input.fromName,
    area: input.location?.label,
    lat: input.location?.lat,
    lng: input.location?.lng,
  });

  const rawText = (input.voiceTranscript || input.text || '').trim();
  const lower = rawText.toLowerCase();

  // Save inbound customer message
  await repo.addMessage(tenant.id, {
    phone: customer.phone,
    role: 'customer',
    direction: 'inbound',
    content:
      input.messageType === 'location' && input.location
        ? `📍 ${input.location.label || `${input.location.lat.toFixed(4)}, ${input.location.lng.toFixed(4)}`}`
        : input.buttonId
          ? rawText || input.buttonId
          : rawText,
    messageType: input.messageType || (input.voiceTranscript ? 'voice' : input.buttonId ? 'interactive' : 'text'),
    meta: {
      ...(input.voiceTranscript
        ? { transcribedFromVoice: true, voiceDurationSec: input.voiceDurationSec || 5 }
        : {}),
      ...(input.location ? { location: input.location } : {}),
    },
  });

  let draft = await repo.getDraft(tenant.id, customer.phone);

  // 1. Handle location pin drop immediately
  if (input.messageType === 'location' && input.location) {
    draft = {
      ...draft,
      deliveryArea: input.location.label || draft.deliveryArea || 'Hyderabad',
      deliveryAddress: input.location.label || 'Shared WhatsApp pin',
      deliveryLat: input.location.lat,
      deliveryLng: input.location.lng,
    };
    await repo.setDraft(tenant.id, customer.phone, draft);

    if (draft.items && draft.items.length > 0) {
      const { text: summaryText } = formatDraftQuoteMessage(tenant, products, draft);
      const reply = await repo.addMessage(tenant.id, {
        phone: customer.phone,
        role: 'agent',
        direction: 'outbound',
        content: `📍 Delivery pin saved (*${draft.deliveryArea}*)!\n\n${summaryText}`,
        messageType: 'interactive',
        meta: {
          engine: 'local-engine',
          buttons: [
            { id: 'confirm_order_upi', title: 'Confirm (UPI)' },
            { id: 'confirm_order_cod', title: 'Confirm (COD)' },
            { id: 'cancel_draft', title: 'Cancel' },
          ],
        },
      });
      await sendWhatsAppCloudMessage({
        to: customer.phone,
        body: reply.content,
        buttons: reply.meta?.buttons,
      });
      return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
    }

    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: `📍 Delivery location saved: *${draft.deliveryArea}*.\nNow send the rice variety & bag count (e.g. _"6 bags Sona Masoori 25kg"_ or a voice note)!`,
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 2. Handle interactive Confirm / Cancel buttons cleanly
  if (
    input.buttonId === 'confirm_order_upi' ||
    input.buttonId === 'confirm_order_cod' ||
    input.buttonId === 'confirm_order' ||
    (draft.awaitingConfirmation && /^(yes|confirm|ok|okay|done|chey|ha|avunu)\b/i.test(lower))
  ) {
    if (draft.items && draft.items.length > 0) {
      const paymentMethod: PaymentMethod =
        input.buttonId === 'confirm_order_cod'
          ? 'cod'
          : input.buttonId === 'confirm_order_upi'
            ? 'upi'
            : detectPaymentMethod(rawText) || draft.paymentMethod || 'upi';

      const res = await submitOrderAndAlertOwner({
        tenant,
        customer,
        items: draft.items,
        paymentMethod,
        deliveryArea: draft.deliveryArea || customer.area,
        deliveryAddress: draft.deliveryAddress || customer.address,
        deliveryLat: draft.deliveryLat ?? customer.lat,
        deliveryLng: draft.deliveryLng ?? customer.lng,
        notes: input.voiceTranscript ? 'Ordered via Telugu/Tenglish voice note' : null,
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

  if (input.buttonId === 'cancel_draft' || /^(cancel|reset|stop|vaddu)\b/i.test(lower)) {
    await repo.setDraft(tenant.id, customer.phone, {});
    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: 'Order draft cleared. Message anytime to see today’s rice rates!',
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    await sendWhatsAppCloudMessage({ to: customer.phone, body: reply.content });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (input.buttonId === 'cmd_catalog') {
    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: formatCatalogText(tenant, products),
      messageType: 'text',
      meta: { engine: 'local-engine' },
    });
    await sendWhatsAppCloudMessage({ to: customer.phone, body: reply.content });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // 3. Try live Vercel AI SDK + Gemini, then OpenRouter when configured
  if (input.buttonId !== 'cmd_sample_order') {
    if (isGeminiConfigured()) {
      const aiRes = await runGeminiCustomerAgent(tenant, customer.phone, customer.name, rawText, input);
      if (aiRes) {
        const reply = aiRes.order
          ? (await repo.listMessages(tenant.id, customer.phone)).slice(-1)[0]
          : await repo.addMessage(tenant.id, {
              phone: customer.phone,
              role: 'agent',
              direction: 'outbound',
              content: aiRes.replyText,
              messageType: 'text',
              meta: { engine: 'gemini' },
            });
        await sendWhatsAppCloudMessage({ to: customer.phone, body: reply.content });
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
    if (isOpenRouterConfigured()) {
      const orRes = await runOpenRouterCustomerAgent(tenant, customer.phone, customer.name, rawText, input);
      if (orRes) {
        const reply = orRes.order
          ? (await repo.listMessages(tenant.id, customer.phone)).slice(-1)[0]
          : await repo.addMessage(tenant.id, {
              phone: customer.phone,
              role: 'agent',
              direction: 'outbound',
              content: orRes.replyText,
              messageType: 'text',
              meta: { engine: 'openrouter' },
            });
        await sendWhatsAppCloudMessage({ to: customer.phone, body: reply.content });
        return {
          latencyMs: Date.now() - started,
          engine: 'openrouter',
          replies: [reply],
          ownerAlerts: orRes.ownerAlerts,
          driverAlerts: [],
          order: orRes.order,
        };
      }
    }
  }

  // 4. Local Multilingual Parser Engine (transparent fallback when no Gemini key)
  if (input.buttonId === 'cmd_sample_order') {
    const sona = products.find((p) => p.sku === 'SM-OLD-25') || products[0];
    draft = {
      ...draft,
      items: [{ productId: sona.id, qty: 6 }],
      deliveryArea: draft.deliveryArea || customer.area || 'Kukatpally (KPHB)',
      paymentMethod: 'upi',
      awaitingConfirmation: true,
    };
    await repo.setDraft(tenant.id, customer.phone, draft);
    const { text: summaryText } = formatDraftQuoteMessage(tenant, products, draft);
    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: summaryText,
      messageType: 'interactive',
      meta: {
        engine: 'local-engine',
        buttons: [
          { id: 'confirm_order_upi', title: 'Confirm (UPI)' },
          { id: 'confirm_order_cod', title: 'Confirm (COD)' },
          { id: 'cancel_draft', title: 'Cancel' },
        ],
      },
    });
    await sendWhatsAppCloudMessage({
      to: customer.phone,
      body: reply.content,
      buttons: reply.meta?.buttons,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  const matchedProduct = matchProductInText(rawText, products);
  const detectedArea = detectHyderabadArea(rawText);
  const detectedPayment = detectPaymentMethod(rawText);

  if (matchedProduct) {
    const qty = parseQuantity(rawText);
    const nextItems = [...(draft.items || [])];
    const existingIdx = nextItems.findIndex((i) => i.productId === matchedProduct.id);
    if (existingIdx >= 0) nextItems[existingIdx] = { productId: matchedProduct.id, qty };
    else nextItems.push({ productId: matchedProduct.id, qty });

    draft = {
      ...draft,
      items: nextItems,
      deliveryArea: detectedArea?.label || draft.deliveryArea,
      deliveryLat: detectedArea?.lat ?? draft.deliveryLat,
      deliveryLng: detectedArea?.lng ?? draft.deliveryLng,
      paymentMethod: detectedPayment || draft.paymentMethod || 'upi',
      awaitingConfirmation: true,
    };
    await repo.setDraft(tenant.id, customer.phone, draft);

    const { text: summaryText } = formatDraftQuoteMessage(tenant, products, draft);
    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: `${input.voiceTranscript ? `🎙️ _Heard:_ "${input.voiceTranscript}"\n\n` : ''}${summaryText}`,
      messageType: 'interactive',
      meta: {
        engine: 'local-engine',
        buttons: [
          { id: 'confirm_order_upi', title: 'Confirm (UPI)' },
          { id: 'confirm_order_cod', title: 'Confirm (COD)' },
          { id: 'cancel_draft', title: 'Cancel' },
        ],
      },
    });
    await sendWhatsAppCloudMessage({
      to: customer.phone,
      body: reply.content,
      buttons: reply.meta?.buttons,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  if (/(rate|price|catalog|list|menu|variet|entha|cost|రేట్|ధర|బియ్యం)/i.test(lower)) {
    const reply = await repo.addMessage(tenant.id, {
      phone: customer.phone,
      role: 'agent',
      direction: 'outbound',
      content: formatCatalogText(tenant, products),
      messageType: 'interactive',
      meta: {
        engine: 'local-engine',
        buttons: [{ id: 'cmd_sample_order', title: 'Order 6 Sona 25kg' }],
      },
    });
    await sendWhatsAppCloudMessage({
      to: customer.phone,
      body: reply.content,
      buttons: reply.meta?.buttons,
    });
    return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
  }

  // Greeting / default guidance
  const reply = await repo.addMessage(tenant.id, {
    phone: customer.phone,
    role: 'agent',
    direction: 'outbound',
    content: `${tenant.greeting}\n\nTry:\n• *"6 bags Sona Masoori 25kg Kukatpally"*\n• *"2 bags HMT 25kg COD Madhapur"*\n• Tap *Today's Rates* below`,
    messageType: 'interactive',
    meta: {
      engine: 'local-engine',
      buttons: [
        { id: 'cmd_catalog', title: "Today's Rates" },
        { id: 'cmd_sample_order', title: '6 Sona 25kg' },
      ],
    },
  });
  await sendWhatsAppCloudMessage({
    to: customer.phone,
    body: reply.content,
    buttons: reply.meta?.buttons,
  });
  return { latencyMs: Date.now() - started, engine: 'local-engine', replies: [reply], ownerAlerts: [], driverAlerts: [] };
}
