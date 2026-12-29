import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { appConfig, isSupabaseRestConfigured } from '@/lib/config';

let cachedSupabase: SupabaseClient | null = null;

export function getSupabaseAdmin(): SupabaseClient | null {
  if (!isSupabaseRestConfigured()) return null;
  if (!cachedSupabase) {
    cachedSupabase = createClient(appConfig.supabaseUrl, appConfig.supabaseServiceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return cachedSupabase;
}
