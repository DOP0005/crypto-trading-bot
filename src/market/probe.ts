import { classifyError, shortMessage } from './errors';
import { parseTimeframe } from './timeframe';
import type { MarketDataSource } from './types';

/** Exchanges con mercado spot líquido en BTC/USDT y velas públicas en ccxt. */
export const PROBE_CANDIDATES = ['okx', 'bybit', 'kucoin', 'gate', 'mexc', 'bitget', 'htx', 'kraken', 'coinbase', 'bitfinex'];

export interface ProbeResult {
  exchange: string;
  status: 'ok' | 'bloqueado' | 'error';
  /** Primera vela disponible a partir de la fecha pedida: indica hasta dónde llega el histórico. */
  historyFrom: number | null;
  /** Última vela recibida: confirma que los datos están al día. */
  latest: number | null;
  detail: string;
}

/**
 * Comprueba si un exchange responde desde esta conexión y cuánto histórico ofrece.
 * Solo hace lecturas públicas.
 */
export async function probeExchange(
  source: MarketDataSource,
  symbol: string,
  timeframe: string,
  historySince: number,
  now: number = Date.now(),
): Promise<ProbeResult> {
  const base = { exchange: source.exchangeId, historyFrom: null, latest: null };
  try {
    const recent = await source.fetchCandles(symbol, timeframe, now - 5 * parseTimeframe(timeframe), 5);
    if (recent.length === 0) {
      return { ...base, status: 'error', detail: 'responde, pero sin velas recientes' };
    }
    const oldest = await source.fetchCandles(symbol, timeframe, historySince, 1);
    const historyFrom = oldest[0]?.openTime ?? null;
    const latest = recent[recent.length - 1]?.openTime ?? null;
    return { ...base, status: 'ok', historyFrom, latest, detail: '' };
  } catch (err) {
    const blocked = err instanceof Error && err.name === 'LocationBlockedError';
    return {
      ...base,
      status: blocked || classifyError(err) === 'blocked' ? 'bloqueado' : 'error',
      detail: shortMessage(err),
    };
  }
}
