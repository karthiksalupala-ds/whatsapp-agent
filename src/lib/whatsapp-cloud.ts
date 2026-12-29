import { appConfig, isWhatsAppCloudConfigured } from './config';
import type { InteractiveButton, InteractiveListMenu } from './types';

const DEMO_FAKE_PHONES = new Set([
  '919848011223',
  '919900055441',
  '919701122334',
  '919849055661',
  '919000123456',
  '919866009911',
  '919866009922',
]);

export async function sendWhatsAppCloudMessage(params: {
  to: string;
  body: string;
  buttons?: InteractiveButton[];
  listMenu?: InteractiveListMenu;
  requestLocation?: boolean;
  header?: string;
  headerImageUrl?: string;
  footer?: string;
  imageUrl?: string;
  documentUrl?: string;
  documentFilename?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!isWhatsAppCloudConfigured()) {
    return { ok: false, skipped: true };
  }

  const endpoint = `https://graph.facebook.com/${appConfig.whatsappApiVersion}/${appConfig.whatsappPhoneNumberId}/messages`;
  const cleanTo = params.to.replace(/[^\d]/g, '');

  // Never send demo simulator seed phone numbers to the live Meta Cloud API
  if (DEMO_FAKE_PHONES.has(cleanTo)) {
    return { ok: false, skipped: true };
  }

  let payload: Record<string, unknown>;
  if (params.documentUrl) {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'document',
      document: {
        link: params.documentUrl,
        filename: params.documentFilename || 'invoice.pdf',
        caption: params.body.slice(0, 1024),
      },
    };
  } else if (params.imageUrl && (!params.buttons || params.buttons.length === 0)) {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'image',
      image: {
        link: params.imageUrl,
        caption: params.body.slice(0, 1024),
      },
    };
  } else if (params.requestLocation) {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'interactive',
      interactive: {
        type: 'location_request_message',
        body: { text: params.body.slice(0, 1024) },
        action: { name: 'send_location' },
      },
    };
  } else if (params.listMenu && params.listMenu.sections.length > 0) {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'interactive',
      interactive: {
        type: 'list',
        ...(params.header ? { header: { type: 'text', text: params.header.slice(0, 60) } } : {}),
        body: { text: params.body.slice(0, 1024) },
        ...(params.footer ? { footer: { text: params.footer.slice(0, 60) } } : {}),
        action: {
          button: params.listMenu.buttonLabel.slice(0, 20),
          sections: params.listMenu.sections.slice(0, 10).map((sec) => ({
            title: sec.title.slice(0, 24),
            rows: sec.rows.slice(0, 10).map((r) => ({
              id: r.id.slice(0, 200),
              title: r.title.slice(0, 24),
              ...(r.description ? { description: r.description.slice(0, 72) } : {}),
            })),
          })),
        },
      },
    };
  } else if (params.buttons && params.buttons.length > 0) {
    const headerBlock = params.headerImageUrl
      ? { type: 'image', image: { link: params.headerImageUrl } }
      : params.header
        ? { type: 'text', text: params.header.slice(0, 60) }
        : undefined;
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'interactive',
      interactive: {
        type: 'button',
        ...(headerBlock ? { header: headerBlock } : {}),
        body: { text: params.body.slice(0, 1024) },
        ...(params.footer ? { footer: { text: params.footer.slice(0, 60) } } : {}),
        action: {
          buttons: params.buttons.slice(0, 3).map((b) => ({
            type: 'reply',
            reply: { id: b.id.slice(0, 256), title: b.title.slice(0, 20) },
          })),
        },
      },
    };
  } else {
    payload = {
      messaging_product: 'whatsapp',
      to: cleanTo,
      type: 'text',
      text: { body: params.body.slice(0, 4096) },
    };
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${appConfig.whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error(`[KaryaFlow] Meta send failed (${res.status}):`, errText);
      return { ok: false, error: `Meta API ${res.status}: ${errText}` };
    }
    console.log(`[KaryaFlow] Meta send OK -> ${cleanTo}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function sendWhatsAppLocationPin(params: {
  to: string;
  lat: number;
  lng: number;
  name: string;
  address?: string;
}): Promise<{ ok: boolean; skipped?: boolean; error?: string }> {
  if (!isWhatsAppCloudConfigured()) return { ok: false, skipped: true };
  const cleanTo = params.to.replace(/[^\d]/g, '');
  if (DEMO_FAKE_PHONES.has(cleanTo)) return { ok: false, skipped: true };

  const endpoint = `https://graph.facebook.com/${appConfig.whatsappApiVersion}/${appConfig.whatsappPhoneNumberId}/messages`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${appConfig.whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        to: cleanTo,
        type: 'location',
        location: {
          latitude: params.lat,
          longitude: params.lng,
          name: params.name.slice(0, 120),
          address: (params.address || 'Hyderabad').slice(0, 200),
        },
      }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      const errText = await res.text();
      console.error(`[KaryaFlow] Meta location send failed (${res.status}):`, errText);
      return { ok: false, error: `Meta API ${res.status}: ${errText}` };
    }
    console.log(`[KaryaFlow] Meta location pin OK -> ${cleanTo}`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function sendWhatsAppTypingIndicator(messageId: string): Promise<void> {
  if (!isWhatsAppCloudConfigured() || !messageId) return;
  const endpoint = `https://graph.facebook.com/${appConfig.whatsappApiVersion}/${appConfig.whatsappPhoneNumberId}/messages`;
  try {
    await fetch(endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${appConfig.whatsappToken}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        messaging_product: 'whatsapp',
        status: 'read',
        message_id: messageId,
        typing_indicator: { type: 'text' },
      }),
    });
  } catch {
    // Non-critical UX hint
  }
}

export async function downloadWhatsAppMedia(mediaId: string): Promise<{
  base64: string;
  mimeType: string;
} | null> {
  if (!isWhatsAppCloudConfigured()) return null;
  try {
    const metaRes = await fetch(
      `https://graph.facebook.com/${appConfig.whatsappApiVersion}/${mediaId}`,
      { headers: { Authorization: `Bearer ${appConfig.whatsappToken}` } }
    );
    if (!metaRes.ok) return null;
    const meta = (await metaRes.json()) as { url?: string; mime_type?: string };
    if (!meta.url) return null;

    const binRes = await fetch(meta.url, {
      headers: { Authorization: `Bearer ${appConfig.whatsappToken}` },
    });
    if (!binRes.ok) return null;
    const arr = await binRes.arrayBuffer();
    return {
      base64: Buffer.from(arr).toString('base64'),
      mimeType: meta.mime_type || 'audio/ogg',
    };
  } catch {
    return null;
  }
}
