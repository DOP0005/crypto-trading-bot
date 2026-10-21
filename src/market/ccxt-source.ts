import * as ccxt from 'ccxt';
import { logger } from '../logger';
import type { Candle, MarketDataSource } from './types';

const MAX_RETRIES = 4;

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Fuente de datos basada en ccxt usando solo endpoints públicos.
 * No se configuran API keys a propósito: en esta fase el bot no puede operar.
 */
export class CcxtMarketDataSource implements MarketDataSource {
  readonly exchangeId: string;
  private readonly exchange: ccxt.Exchange;

  constructor(exchangeId: string) {
    const ExchangeClass = (ccxt as unknown as Record<string, new (opts: object) => ccxt.Exchange>)[exchangeId];
    if (typeof ExchangeClass !== 'function') {
      throw new Error(`Exchange desconocido en ccxt: "${exchangeId}"`);
    }
    this.exchangeId = exchangeId;
    this.exchange = new ExchangeClass({ enableRateLimit: true });
    if (!this.exchange.has['fetchOHLCV']) {
      throw new Error(`El exchange "${exchangeId}" no ofrece velas (fetchOHLCV)`);
    }
  }

  async fetchCandles(symbol: string, timeframe: string, since: number, limit: number): Promise<Candle[]> {
    for (let attempt = 1; ; attempt++) {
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
        const transient = err instanceof ccxt.NetworkError;
        if (!transient || attempt >= MAX_RETRIES) {
          throw err;
        }
        const wait = 1000 * 2 ** attempt;
        logger.warn(`Error de red en ${this.exchangeId} (${(err as Error).message}). Reintento ${attempt} en ${wait} ms`);
        await sleep(wait);
      }
    }
  }
}
