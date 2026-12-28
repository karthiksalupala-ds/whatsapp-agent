import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';
import { appConfig, isSupabaseDbConfigured } from '@/lib/config';

type DrizzleDb = ReturnType<typeof drizzle<typeof schema>>;

let cachedDb: DrizzleDb | null = null;

export function getPostgresDb(): DrizzleDb | null {
  if (!isSupabaseDbConfigured()) return null;
  if (!cachedDb) {
    const client = postgres(appConfig.databaseUrl, {
      prepare: false,
      max: 5,
    });
    cachedDb = drizzle(client, { schema });
  }
  return cachedDb;
}
