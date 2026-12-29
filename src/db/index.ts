import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      min: 0,
      idleTimeoutMillis: 10000,
      connectionTimeoutMillis: 15000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 10000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err: Error & { code?: string }) => {
      const msg = err?.message || '';
      const code = err?.code || '';
      const isTransientIdleDisconnect =
        /connection terminated unexpectedly|server closed the connection unexpectedly|connection ended unexpectedly/i.test(
          msg
        ) ||
        code === 'ECONNRESET' ||
        code === 'EPIPE' ||
        code === '57P01' ||
        code === '57P02' ||
        code === '57P03';
      if (isTransientIdleDisconnect) {
        console.warn(`[SQL Pool] Idle connection recycled (${code || msg || 'disconnected'}). Next query will reconnect automatically.`);
        return;
      }
      console.error('[SQL Pool] Unexpected idle client error:', code ? `${code}: ${msg}` : msg);
    });
  }
  return global._postgresPool;
};

export const pool = createPool();
export const db = drizzle(pool, { schema });
