import { CandleCollector } from '../src/collector/collector';
import { FakeSource, HOUR, InMemoryStore, T0 } from './helpers';

const key = { exchange: 'fake', symbol: 'BTC/USDT', timeframe: '1h' };

function setup(opts: { hours: number; nowOffset: number; batchLimit?: number; missing?: number[] }) {
  const source = new FakeSource(T0, T0 + opts.hours * HOUR, new Set(opts.missing ?? []));
  const store = new InMemoryStore();
  let now = T0 + opts.nowOffset;
  const collector = new CandleCollector(source, store, {
    timeframe: '1h',
    backfillFrom: T0,
    batchLimit: opts.batchLimit ?? 1000,
    now: () => now,
  });
  return { source, store, collector, setNow: (ms: number) => (now = ms) };
}

describe('CandleCollector', () => {
  it('descarga el histórico paginando en lotes', async () => {
    const { source, store, collector } = setup({ hours: 25, nowOffset: 25 * HOUR, batchLimit: 10 });

    const result = await collector.sync('BTC/USDT');

    expect(result.written).toBe(25);
    expect(await store.openTimes(key)).toHaveLength(25);
    expect(source.calls.map((c) => c.since)).toEqual([T0, T0 + 10 * HOUR, T0 + 20 * HOUR]);
    expect(result.lastOpenTime).toBe(T0 + 24 * HOUR);
  });

  it('sigue paginando si el exchange devuelve menos velas de las pedidas (OKX: 300 por petición)', async () => {
    const source = new FakeSource(T0, T0 + 1000 * HOUR, new Set(), new Map(), 300);
    const store = new InMemoryStore();
    const collector = new CandleCollector(source, store, {
      timeframe: '1h',
      backfillFrom: T0,
      batchLimit: 1000,
      now: () => T0 + 1000 * HOUR,
    });

    const result = await collector.sync('BTC/USDT');

    expect(result.written).toBe(1000);
    expect(result.lastOpenTime).toBe(T0 + 999 * HOUR);
    expect(source.calls.map((c) => c.since)).toEqual([T0, T0 + 300 * HOUR, T0 + 600 * HOUR, T0 + 900 * HOUR]);
  });

  it('termina cuando el exchange solo devuelve la vela en curso', async () => {
    // Son las 10:30: el exchange ya tiene la vela de las 10:00, pero aún no está cerrada.
    const source = new FakeSource(T0, T0 + 11 * HOUR, new Set(), new Map(), 3);
    const store = new InMemoryStore();
    const collector = new CandleCollector(source, store, { timeframe: '1h', backfillFrom: T0, now: () => T0 + 10.5 * HOUR });

    const result = await collector.sync('BTC/USDT');

    expect(result.written).toBe(10);
    expect(source.calls.at(-1)?.since).toBe(T0 + 9 * HOUR);
  });

  it('no guarda la vela que todavía está abierta', async () => {
    // Son las 10:30: la vela de las 10:00 sigue en curso.
    const { store, collector } = setup({ hours: 11, nowOffset: 10.5 * HOUR });

    await collector.sync('BTC/USDT');

    expect(await store.latestOpenTime(key)).toBe(T0 + 9 * HOUR);
  });

  it('continúa desde la última vela guardada', async () => {
    const { source, store, collector, setNow } = setup({ hours: 48, nowOffset: 10 * HOUR });
    await collector.sync('BTC/USDT');
    source.calls = [];

    setNow(T0 + 15 * HOUR);
    const result = await collector.sync('BTC/USDT');

    expect(source.calls[0]?.since).toBe(T0 + 10 * HOUR);
    expect(result.written).toBe(5);
    expect(await store.openTimes(key)).toHaveLength(15);
  });

  it('es idempotente: sin velas nuevas no pide nada', async () => {
    const { source, collector } = setup({ hours: 10, nowOffset: 10 * HOUR });
    await collector.sync('BTC/USDT');
    source.calls = [];

    const result = await collector.sync('BTC/USDT');

    expect(source.calls).toHaveLength(0);
    expect(result.written).toBe(0);
  });

  it('descarta velas inválidas sin detener la sincronización', async () => {
    const source = new FakeSource(T0, T0 + 5 * HOUR, new Set(), new Map([[T0 + 2 * HOUR, { high: 1, low: 2 }]]));
    const store = new InMemoryStore();
    const collector = new CandleCollector(source, store, {
      timeframe: '1h',
      backfillFrom: T0,
      now: () => T0 + 5 * HOUR,
    });

    const result = await collector.sync('BTC/USDT');

    expect(result).toMatchObject({ written: 4, rejected: 1, lastOpenTime: T0 + 4 * HOUR });
  });

  it('salta los huecos del exchange sin quedarse atascado', async () => {
    const { store, collector } = setup({ hours: 30, nowOffset: 30 * HOUR, batchLimit: 10, missing: [T0 + 5 * HOUR, T0 + 6 * HOUR] });

    await collector.sync('BTC/USDT');

    expect(await store.openTimes(key)).toHaveLength(28);
  });

  it('si el par empezó a cotizar después de BACKFILL_FROM, arranca desde su primera vela', async () => {
    const source = new FakeSource(T0 + 100 * HOUR, T0 + 105 * HOUR);
    const store = new InMemoryStore();
    const collector = new CandleCollector(source, store, { timeframe: '1h', backfillFrom: T0, now: () => T0 + 200 * HOUR });

    const result = await collector.sync('BTC/USDT');

    expect(result.written).toBe(5);
    expect((await store.openTimes(key))[0]).toBe(T0 + 100 * HOUR);
  });
});
