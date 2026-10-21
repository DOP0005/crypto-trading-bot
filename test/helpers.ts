import type { Candle, MarketDataSource } from '../src/market/types';
import type { CandleStore, SeriesKey, SeriesSummary } from '../src/storage/candle-store';

export const HOUR = 3_600_000;
export const T0 = Date.UTC(2024, 0, 1); // 2024-01-01T00:00Z

export function candle(openTime: number, overrides: Partial<Candle> = {}): Candle {
  return {
    exchange: 'fake',
    symbol: 'BTC/USDT',
    timeframe: '1h',
    openTime,
    open: 100,
    high: 110,
    low: 90,
    close: 105,
    volume: 10,
    ...overrides,
  };
}

/** Exchange simulado: tiene una vela por hora entre `start` y `end` (excluido), salvo las de `missing`. */
export class FakeSource implements MarketDataSource {
  readonly exchangeId = 'fake';
  calls: Array<{ since: number; limit: number }> = [];

  constructor(
    private readonly start: number,
    private readonly end: number,
    private readonly missing = new Set<number>(),
    private readonly overrides = new Map<number, Partial<Candle>>(),
    /** Máximo de velas que el exchange devuelve por petición, pida lo que se pida. */
    private readonly pageCap = Infinity,
  ) {}

  async fetchCandles(symbol: string, timeframe: string, since: number, limit: number): Promise<Candle[]> {
    this.calls.push({ since, limit });
    const out: Candle[] = [];
    // Como los exchanges reales, si `since` es anterior al inicio devuelve desde el inicio.
    const max = Math.min(limit, this.pageCap);
    for (let t = Math.max(since, this.start); t < this.end && out.length < max; t += HOUR) {
      if (!this.missing.has(t)) out.push(candle(t, { symbol, timeframe, ...this.overrides.get(t) }));
    }
    return out;
  }
}

export class InMemoryStore implements CandleStore {
  readonly rows = new Map<string, Candle>();

  private static id(c: SeriesKey & { openTime: number }) {
    return `${c.exchange}|${c.symbol}|${c.timeframe}|${c.openTime}`;
  }

  private series(key: SeriesKey): Candle[] {
    return [...this.rows.values()]
      .filter((c) => c.exchange === key.exchange && c.symbol === key.symbol && c.timeframe === key.timeframe)
      .sort((a, b) => a.openTime - b.openTime);
  }

  async upsert(candles: Candle[]): Promise<number> {
    for (const c of candles) this.rows.set(InMemoryStore.id(c), c);
    return candles.length;
  }

  async latestOpenTime(key: SeriesKey): Promise<number | null> {
    const s = this.series(key);
    return s.length ? (s[s.length - 1] as Candle).openTime : null;
  }

  async range(key: SeriesKey, from: number, to: number): Promise<Candle[]> {
    return this.series(key).filter((c) => c.openTime >= from && c.openTime < to);
  }

  async openTimes(key: SeriesKey): Promise<number[]> {
    return this.series(key).map((c) => c.openTime);
  }

  async summary(): Promise<SeriesSummary[]> {
    return [];
  }
}
