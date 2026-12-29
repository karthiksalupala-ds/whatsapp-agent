import type { SystemHealth } from './types';

export const appConfig = {
  appUrl: (
    process.env.NEXT_PUBLIC_APP_URL ||
    (process.env.VERCEL_PROJECT_PRODUCTION_URL
      ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
      : 'http://localhost:3000')
  ).replace(/\/$/, ''),
  dashboardPasscode: (process.env.DASHBOARD_PASSCODE || 'demo123').trim(),
  databaseUrl: (process.env.DATABASE_URL || '').trim(),
  supabaseUrl: (process.env.NEXT_PUBLIC_SUPABASE_URL || '').trim(),
  supabaseServiceRoleKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  geminiApiKey: (
    process.env.GOOGLE_GENERATIVE_AI_API_KEY ||
    process.env.GEMINI_API_KEY ||
    ''
  ).trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite').trim(),
  openrouterApiKey: (process.env.OPENROUTER_API_KEY || '').trim(),
  openrouterModel: (process.env.OPENROUTER_MODEL || 'google/gemini-2.5-flash').trim(),
  whatsappVerifyToken: (process.env.WHATSAPP_VERIFY_TOKEN || 'karyaflow-verify-token').trim(),
  whatsappToken: (process.env.WHATSAPP_TOKEN || '').trim(),
  whatsappPhoneNumberId: (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim(),
  whatsappApiVersion: (process.env.WHATSAPP_API_VERSION || 'v22.0').trim(),
  whatsappAppSecret: (process.env.WHATSAPP_APP_SECRET || '').trim(),
  googleSheetsWebhookUrl: (process.env.GOOGLE_SHEETS_WEBHOOK_URL || '').trim(),
  defaultTenantId: 'sri-laxmi-rice-mill',
};

export function isSupabaseDbConfigured(): boolean {
  return appConfig.databaseUrl.startsWith('postgres');
}

export function isSupabaseRestConfigured(): boolean {
  return appConfig.supabaseUrl.startsWith('http') && appConfig.supabaseServiceRoleKey.length > 0;
}

export function isGeminiConfigured(): boolean {
  return appConfig.geminiApiKey.length > 0;
}

export function isOpenRouterConfigured(): boolean {
  return appConfig.openrouterApiKey.length > 0;
}

export function isWhatsAppCloudConfigured(): boolean {
  return appConfig.whatsappToken.length > 0 && appConfig.whatsappPhoneNumberId.length > 0;
}

export function getSystemHealth(): SystemHealth {
  const aiMode = isGeminiConfigured()
    ? 'gemini-ai-sdk'
    : isOpenRouterConfigured()
      ? 'openrouter'
      : 'local-parser';
  return {
    dbMode: isSupabaseRestConfigured()
      ? 'supabase-rest'
      : isSupabaseDbConfigured()
        ? 'supabase-postgres'
        : 'local-demo-store',
    aiMode,
    aiModel: isGeminiConfigured() ? appConfig.geminiModel : appConfig.openrouterModel,
    whatsappMode: isWhatsAppCloudConfigured() ? 'meta-cloud-api' : 'simulator-only',
    sheetsConfigured: appConfig.googleSheetsWebhookUrl.length > 0,
    passcodeProtected: appConfig.dashboardPasscode.length > 0,
  };
}
