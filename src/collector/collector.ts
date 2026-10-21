import { logger } from '../logger';
import { isClosed, parseTimeframe } from '../market/timeframe';
import type { Candle, MarketDataSource } from '../market/types';
import type { CandleStore } from '../storage/candle-store';
import { validateCandle } from './validation';

export interface CollectorOptions {
  timeframe: string;
  /** Fecha (ms UTC) desde la que se descarga si la serie está vacía. */
  backfillFrom: number;
  /** Velas por petición. 1000 lo aceptan la mayoría de exchanges. */
  batchLimit?: number;
  now?: () => number;
}

export interface SyncResult {
  symbol: string;
  written: number;
  rejected: number;
  /** Última vela guardada tras la sincronización (ms UTC), o null si no hay datos. */
  lastOpenTime: number | null;
}

/**
 * Descarga velas cerradas y las guarda. Es incremental e idempotente:
 * continúa desde la última vela guardada y re-ejecutarlo no duplica nada.
 */
export class CandleCollector {
  private readonly timeframeMs: number;
  private readonly batchLimit: number;
  private readonly now: () => number;

  constructor(
    private readonly source: MarketDataSource,
    private readonly store: CandleStore,
    private readonly options: CollectorOptions,
  ) {
    this.timeframeMs = parseTimeframe(options.timeframe);
    this.batchLimit = options.batchLimit ?? 1000;
    this.now = options.now ?? Date.now;
  }

  async sync(symbol: string): Promise<SyncResult> {
    const key = { exchange: this.source.exchangeId, symbol, timeframe: this.options.timeframe };
    const latest = await this.store.latestOpenTime(key);
    let since = latest !== null ? latest + this.timeframeMs : this.options.backfillFrom;
    let lastOpenTime = latest;
    let written = 0;
    let rejected = 0;

    while (isClosed(since, this.timeframeMs, this.now())) {
      const batch = await this.source.fetchCandles(symbol, this.options.timeframe, since, this.batchLimit);
      const now = this.now();
      // Solo velas nuevas y cerradas: la vela en curso todavía cambia de precio.
      const fresh = batch.filter((c) => c.openTime >= since && isClosed(c.openTime, this.timeframeMs, now));
      if (fresh.length === 0) break;

      const valid: Candle[] = [];
      for (const candle of fresh) {
        const problem = validateCandle(candle, this.timeframeMs);
        if (problem) {
          rejected++;
          logger.warn(`${symbol} vela ${new Date(candle.openTime).toISOString()} descartada: ${problem}`);
        } else {
          valid.push(candle);
        }
      }

      written += await this.store.upsert(valid);
      const newest = (fresh[fresh.length - 1] as Candle).openTime;
      if (valid.length > 0) {
        lastOpenTime = Math.max(lastOpenTime ?? 0, (valid[valid.length - 1] as Candle).openTime);
      }
      logger.info(`${symbol} ${this.options.timeframe}: +${valid.length} velas hasta ${new Date(newest).toISOString()}`);

      // No se para porque el lote venga incompleto: cada exchange tiene su propio
      // máximo por petición (OKX devuelve 300 aunque se pidan 1000). El bucle termina
      // cuando ya no hay velas cerradas nuevas, o cuando `since` alcanza el presente.
      since = newest + this.timeframeMs;
    }

    return { symbol, written, rejected, lastOpenTime };
  }
}
