import 'reflect-metadata';
import { Command } from 'commander';
import type { DataSource } from 'typeorm';
import { CandleCollector } from './collector/collector';
import { findGaps } from './collector/validation';
import { loadConfig, type AppConfig } from './config';
import { logger } from './logger';
import { CcxtMarketDataSource } from './market/ccxt-source';
import { LocationBlockedError } from './market/errors';
import { PROBE_CANDIDATES, probeExchange } from './market/probe';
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
      if (err instanceof LocationBlockedError) {
        // Afecta a todos los pares por igual: no tiene sentido seguir intentando.
        logger.error(err.message);
        process.exitCode = 1;
        return;
      }
      // Cualquier otro fallo en un par no detiene a los demás.
      logger.error(`${symbol}: ${(err as Error).message}`);
      process.exitCode = 1;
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

program
  .command('probe')
  .description('Comprueba qué exchanges responden desde tu conexión y cuánto histórico ofrecen')
  .argument('[exchanges...]', 'ids de ccxt a probar (por defecto, una lista de exchanges líquidos)')
  .action(async (ids: string[]) => {
    // No necesita base de datos: solo lee el .env si existe.
    const timeframe = process.env.TIMEFRAME ?? '1h';
    const since = Date.parse(process.env.BACKFILL_FROM ?? '2021-01-01');
    const symbol = 'BTC/USDT';
    const candidates = ids.length ? ids : PROBE_CANDIDATES;
    logger.info(`Probando ${candidates.length} exchanges con ${symbol} ${timeframe}...`);

    const results = await Promise.all(
      candidates.map(async (id) => {
        try {
          return await probeExchange(new CcxtMarketDataSource(id, { maxRetries: 0, timeoutMs: 15_000 }), symbol, timeframe, since);
        } catch (err) {
          return { exchange: id, status: 'error' as const, historyFrom: null, latest: null, detail: (err as Error).message };
        }
      }),
    );

    const order = { ok: 0, error: 1, bloqueado: 2 };
    results.sort((a, b) => order[a.status] - order[b.status] || (a.historyFrom ?? Infinity) - (b.historyFrom ?? Infinity));
    console.table(
      results.map((r) => ({
        exchange: r.exchange,
        estado: r.status,
        'histórico desde': r.historyFrom ? iso(r.historyFrom).slice(0, 10) : '',
        'última vela': r.latest ? iso(r.latest).slice(0, 16) : '',
        detalle: r.detail.slice(0, 70),
      })),
    );

    const usable = results.filter((r) => r.status === 'ok');
    if (usable.length === 0) {
      logger.warn('Ningún exchange respondió desde esta conexión.');
      process.exitCode = 1;
    } else {
      logger.info(`Pon EXCHANGE=<uno de los "ok"> en tu .env. Mejor el que tenga el histórico más antiguo.`);
    }
  });

program.parseAsync().catch((err: Error) => {
  logger.error(err.message);
  process.exitCode = 1;
});
