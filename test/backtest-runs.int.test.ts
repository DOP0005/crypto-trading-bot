import type { DataSource } from 'typeorm';
import { BacktestRunStore, type NewBacktestRun } from '../src/storage/backtest-run-store';
import { createDataSource } from '../src/storage/data-source';

/** Solo corre con TEST_DATABASE_URL (borra las tablas de esa base). */
const url = process.env.TEST_DATABASE_URL;
const describeDb = url ? describe : describe.skip;

describeDb('BacktestRunStore (PostgreSQL)', () => {
  let ds: DataSource;
  let store: BacktestRunStore;

  const run = (overrides: Partial<NewBacktestRun> = {}): NewBacktestRun => ({
    exchange: 'okx',
    symbol: 'BTC/USDT',
    timeframe: '1h',
    strategy: 'sma-cross',
    params: { fast: 20, slow: 50 },
    period: 'test',
    rangeFrom: new Date(Date.UTC(2025, 0, 1)),
    rangeTo: new Date(Date.UTC(2026, 9, 1)),
    touchesTest: true,
    config: { initialCapital: 1000, feeRate: 0.001, slippageRate: 0.0005, positionFraction: 1 },
    metrics: { totalReturn: 0.1, profitFactor: null },
    benchmark: { totalReturn: 0.3 },
    ...overrides,
  });

  beforeAll(async () => {
    ds = createDataSource(url as string, false);
    await ds.initialize();
    await ds.query('DROP TABLE IF EXISTS backtest_runs, candles, migrations');
    await ds.runMigrations();
    store = new BacktestRunStore(ds);
  });

  afterAll(async () => {
    await ds?.destroy();
  });

  beforeEach(async () => {
    await ds.query('DELETE FROM backtest_runs');
  });

  it('cuenta los usos del examen por estrategia y parámetros exactos', async () => {
    await store.save(run());
    await store.save(run());
    await store.save(run({ params: { fast: 10, slow: 50 } }));
    await store.save(run({ touchesTest: false, period: 'train' }));
    await store.save(run({ symbol: 'ETH/USDT' }));

    const key = { exchange: 'okx', symbol: 'BTC/USDT', timeframe: '1h', strategy: 'sma-cross' };
    expect(await store.countTestRuns({ ...key, params: { fast: 20, slow: 50 } })).toBe(2);
    // El orden de las claves no importa: jsonb compara por contenido.
    expect(await store.countTestRuns({ ...key, params: { slow: 50, fast: 20 } })).toBe(2);
    expect(await store.countTestRuns({ ...key, params: { fast: 10, slow: 50 } })).toBe(1);
    expect(await store.countTestRuns({ ...key, params: { fast: 5, slow: 50 } })).toBe(0);
  });

  it('lista las ejecuciones más recientes primero, con las métricas intactas', async () => {
    await store.save(run({ period: 'train', touchesTest: false }));
    await store.save(run());
    const rows = await store.recent(10);
    expect(rows.map((r) => r.period)).toEqual(['test', 'train']);
    expect(rows[0]!.metrics).toEqual({ totalReturn: 0.1, profitFactor: null });
    expect(rows[0]!.createdAt).toBeInstanceOf(Date);
  });
});
