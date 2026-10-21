import 'reflect-metadata';
import { Command } from 'commander';
import type { DataSource } from 'typeorm';
import { CandleCollector } from './collector/collector';
import { findGaps } from './collector/validation';
import { loadConfig, type AppConfig } from './config';
import { logger } from './logger';
import { CcxtMarketDataSource } from './market/ccxt-source';
import { parseTimeframe } from './market/timeframe';
import { TypeOrmCandleStore } from './storage/candle-store';
import { createDataSource } from './storage/data-source';

const iso = (ms: number | null) => (ms === null ? '—' : new Date(ms).toISOString());

async function withDb<T>(config: AppConfig, fn: (ds: DataSource) => Promise<T>): Promise<T> {
  const ds = createDataSource(config.DATABASE_URL, config.DATABASE_SSL);
  await ds.initialize();
  try {
    return await fn(ds);
  } finally {
    await ds.destroy();
  }
}

async function syncAll(config: AppConfig, ds: DataSource): Promise<void> {
  const collector = new CandleCollector(new CcxtMarketDataSource(config.EXCHANGE), new TypeOrmCandleStore(ds), {
    timeframe: config.TIMEFRAME,
    backfillFrom: config.BACKFILL_FROM,
  });
  for (const symbol of config.SYMBOLS) {
    try {
      const r = await collector.sync(symbol);
      logger.info(`${symbol}: ${r.written} velas guardadas, ${r.rejected} descartadas, última ${iso(r.lastOpenTime)}`);
    } catch (err) {
      // Un par que falla no detiene a los demás.
      logger.error(`${symbol}: ${(err as Error).message}`);
    }
  }
}

const program = new Command()
  .name('trading-bot')
  .description('Bot de trading cripto — fase 1: recolección de datos de mercado');

program
  .command('migrate')
  .description('Crea o actualiza las tablas de la base de datos')
  .action(async () => {
    const config = loadConfig();
    await withDb(config, async (ds) => {
      const applied = await ds.runMigrations();
      logger.info(applied.length ? `Migraciones aplicadas: ${applied.map((m) => m.name).join(', ')}` : 'La base de datos ya estaba al día');
    });
  });

program
  .command('sync')
  .description('Descarga el histórico (la primera vez) y las velas nuevas de cada par')
  .action(async () => {
    const config = loadConfig();
    await withDb(config, (ds) => syncAll(config, ds));
  });

program
  .command('watch')
  .description('Sincroniza en bucle cada SYNC_INTERVAL_MINUTES minutos')
  .action(async () => {
    const config = loadConfig();
    const ds = createDataSource(config.DATABASE_URL, config.DATABASE_SSL);
    await ds.initialize();
    let stopping = false;
    const stop = () => {
      stopping = true;
      logger.info('Deteniendo tras la sincronización en curso...');
    };
    process.on('SIGINT', stop);
    process.on('SIGTERM', stop);

    const intervalMs = config.SYNC_INTERVAL_MINUTES * 60_000;
    while (!stopping) {
      await syncAll(config, ds);
      for (let waited = 0; waited < intervalMs && !stopping; waited += 1000) {
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    await ds.destroy();
  });

program
  .command('status')
  .description('Muestra cuántas velas hay guardadas por par')
  .action(async () => {
    const config = loadConfig();
    await withDb(config, async (ds) => {
      const rows = await new TypeOrmCandleStore(ds).summary(config.EXCHANGE);
      if (rows.length === 0) {
        logger.info(`No hay velas guardadas para ${config.EXCHANGE}. Ejecuta "npm run sync".`);
        return;
      }
      console.table(rows.map((r) => ({ par: r.symbol, temporalidad: r.timeframe, velas: r.count, desde: iso(r.first), hasta: iso(r.last) })));
    });
  });

program
  .command('gaps')
  .description('Detecta velas que faltan en la serie guardada')
  .action(async () => {
    const config = loadConfig();
    const tfMs = parseTimeframe(config.TIMEFRAME);
    await withDb(config, async (ds) => {
      const store = new TypeOrmCandleStore(ds);
      for (const symbol of config.SYMBOLS) {
        const times = await store.openTimes({ exchange: config.EXCHANGE, symbol, timeframe: config.TIMEFRAME });
        if (times.length === 0) {
          logger.warn(`${symbol}: no hay velas guardadas todavía`);
          continue;
        }
        const gaps = findGaps(times, tfMs);
        if (gaps.length === 0) {
          logger.info(`${symbol}: serie completa, sin huecos`);
          continue;
        }
        const total = gaps.reduce((sum, g) => sum + g.missing, 0);
        logger.warn(`${symbol}: ${gaps.length} huecos, ${total} velas faltantes`);
        for (const g of gaps.slice(0, 20)) {
          console.log(`  ${iso(g.from)} → ${iso(g.to)} (${g.missing})`);
        }
        if (gaps.length > 20) console.log(`  ... y ${gaps.length - 20} más`);
      }
    });
  });

program.parseAsync().catch((err: Error) => {
  logger.error(err.message);
  process.exitCode = 1;
});
