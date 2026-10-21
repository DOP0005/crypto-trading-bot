import * as ccxt from 'ccxt';
import { logger } from '../logger';
import { classifyError, LocationBlockedError, shortMessage } from './errors';
import type { Candle, MarketDataSource } from './types';

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export interface CcxtSourceOptions {
  /** Reintentos ante fallos pasajeros de red. Los bloqueos geográficos nunca se reintentan. */
  maxRetries?: number;
  timeoutMs?: number;
}

/**
 * Fuente de datos basada en ccxt usando solo endpoints públicos.
 * No se configuran API keys a propósito: en esta fase el bot no puede operar.
 */
export class CcxtMarketDataSource implements MarketDataSource {
  readonly exchangeId: string;
  private readonly exchange: ccxt.Exchange;
  private readonly maxRetries: number;

  constructor(exchangeId: string, options: CcxtSourceOptions = {}) {
    const ExchangeClass = (ccxt as unknown as Record<string, new (opts: object) => ccxt.Exchange>)[exchangeId];
    if (typeof ExchangeClass !== 'function') {
      throw new Error(`Exchange desconocido en ccxt: "${exchangeId}"`);
    }
    this.exchangeId = exchangeId;
    this.maxRetries = options.maxRetries ?? 3;
    this.exchange = new ExchangeClass({ enableRateLimit: true, timeout: options.timeoutMs ?? 30_000 });
    if (!this.exchange.has['fetchOHLCV']) {
      throw new Error(`El exchange "${exchangeId}" no ofrece velas (fetchOHLCV)`);
    }
  }

  async fetchCandles(symbol: string, timeframe: string, since: number, limit: number): Promise<Candle[]> {
    for (let attempt = 0; ; attempt++) {
      try {
        const rows = await this.exchange.fetchOHLCV(symbol, timeframe, since, limit);
        return rows.map((row) => ({
          exchange: this.exchangeId,
          symbol,
          timeframe,
          openTime: Number(row[0]),
          open: Number(row[1]),
          high: Number(row[2]),
          low: Number(row[3]),
          close: Number(row[4]),
          volume: Number(row[5]),
        }));
      } catch (err) {
        const kind = classifyError(err);
        if (kind === 'blocked') throw new LocationBlockedError(this.exchangeId, shortMessage(err));
        if (kind === 'fatal' || attempt >= this.maxRetries) throw err;
        const wait = 1000 * 2 ** (attempt + 1);
        logger.warn(`Error de red en ${this.exchangeId} (${shortMessage(err)}). Reintento ${attempt + 1} en ${wait} ms`);
        await sleep(wait);
      }
    }
  }
}
