import 'dotenv/config';
import { z } from 'zod';
import { parseTimeframe } from './market/timeframe';

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, 'DATABASE_URL es obligatoria'),
  DATABASE_SSL: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  EXCHANGE: z.string().default('binance'),
  SYMBOLS: z
    .string()
    .default('BTC/USDT,ETH/USDT')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  TIMEFRAME: z
    .string()
    .default('1h')
    .refine((tf) => {
      try {
        parseTimeframe(tf);
        return true;
      } catch {
        return false;
      }
    }, 'TIMEFRAME no válido (ejemplos: 1m, 15m, 1h, 4h, 1d)'),
  BACKFILL_FROM: z
    .string()
    .default('2021-01-01')
    .transform((v, ctx) => {
      const ms = Date.parse(v);
      if (Number.isNaN(ms)) {
        ctx.addIssue({ code: 'custom', message: 'BACKFILL_FROM no es una fecha válida' });
        return z.NEVER;
      }
      return ms;
    }),
  SYNC_INTERVAL_MINUTES: z.coerce.number().int().positive().default(15),
});

export type AppConfig = z.infer<typeof envSchema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    const details = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Configuración inválida:\n${details}`);
  }
  return result.data;
}
