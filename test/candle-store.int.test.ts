import type { DataSource } from 'typeorm';
import { TypeOrmCandleStore } from '../src/storage/candle-store';
import { createDataSource } from '../src/storage/data-source';
import { candle, HOUR, T0 } from './helpers';

/**
 * Prueba de integración contra PostgreSQL real.
 * Solo corre si TEST_DATABASE_URL está definida (borra la tabla candles de esa base).
 */
const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('TypeOrmCandleStore (PostgreSQL)', () => {
  let ds: DataSource;
  let store: TypeOrmCandleStore;
  const key = { exchange: 'fake', symbol: 'BTC/USDT', timeframe: '1h' };

  beforeAll(async () => {
    ds = createDataSource(url as string, false);
    await ds.initialize();
    await ds.query('DROP TABLE IF EXISTS backtest_runs, candles, migrations');
    await ds.runMigrations();
    store = new TypeOrmCandleStore(ds);
  });

  afterAll(async () => {
    await ds?.destroy();
  });

  beforeEach(async () => {
    await ds.query('DELETE FROM candles');
  });

  it('guarda velas y devuelve la última', async () => {
    await store.upsert([candle(T0), candle(T0 + HOUR), candle(T0 + 2 * HOUR)]);
    expect(await store.latestOpenTime(key)).toBe(T0 + 2 * HOUR);
    expect(await store.openTimes(key)).toEqual([T0, T0 + HOUR, T0 + 2 * HOUR]);
  });

  it('upsert no duplica y actualiza valores', async () => {
    await store.upsert([candle(T0, { close: 100 })]);
    await store.upsert([candle(T0, { close: 101 })]);
    const rows = await ds.query('SELECT close FROM candles');
    expect(rows).toEqual([{ close: 101 }]);
  });

  it('separa series por par y temporalidad', async () => {
    await store.upsert([candle(T0), candle(T0, { symbol: 'ETH/USDT' }), candle(T0, { timeframe: '4h' })]);
    expect(await store.openTimes(key)).toEqual([T0]);
    expect(await store.latestOpenTime({ ...key, symbol: 'SOL/USDT' })).toBeNull();
  });

  it('resume las series guardadas', async () => {
    await store.upsert([candle(T0), candle(T0 + HOUR), candle(T0, { symbol: 'ETH/USDT' })]);
    expect(await store.summary('fake')).toEqual([
      { symbol: 'BTC/USDT', timeframe: '1h', count: 2, first: T0, last: T0 + HOUR },
      { symbol: 'ETH/USDT', timeframe: '1h', count: 1, first: T0, last: T0 },
    ]);
  });

  it('la base de datos rechaza velas incoherentes', async () => {
    await expect(store.upsert([candle(T0, { high: 1, low: 2 })])).rejects.toThrow();
  });

  it('devuelve un rango [from, to) ordenado y con los valores intactos', async () => {
    await store.upsert([candle(T0 + 2 * HOUR, { close: 102 }), candle(T0, { close: 100 }), candle(T0 + HOUR, { close: 101 })]);
    const rows = await store.range(key, T0 + HOUR, T0 + 3 * HOUR);
    expect(rows.map((c) => [c.openTime, c.close])).toEqual([
      [T0 + HOUR, 101],
      [T0 + 2 * HOUR, 102],
    ]);
    expect(rows[0]).toEqual(candle(T0 + HOUR, { close: 101 }));
  });

  it('maneja lotes grandes en varios trozos', async () => {
    const many = Array.from({ length: 1200 }, (_, i) => candle(T0 + i * HOUR));
    await store.upsert(many);
    expect(await store.openTimes(key)).toHaveLength(1200);
  });
});
