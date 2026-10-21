import { loadConfig } from '../src/config';

describe('loadConfig', () => {
  const base = { DATABASE_URL: 'postgres://u:p@localhost:5432/db' };

  it('aplica valores por defecto', () => {
    const config = loadConfig(base);
    expect(config).toMatchObject({
      EXCHANGE: 'binance',
      SYMBOLS: ['BTC/USDT', 'ETH/USDT'],
      TIMEFRAME: '1h',
      DATABASE_SSL: false,
      SYNC_INTERVAL_MINUTES: 15,
    });
    expect(config.BACKFILL_FROM).toBe(Date.UTC(2021, 0, 1));
  });

  it('separa y limpia la lista de pares', () => {
    expect(loadConfig({ ...base, SYMBOLS: ' SOL/USDT , ,BTC/USDT ' }).SYMBOLS).toEqual(['SOL/USDT', 'BTC/USDT']);
  });

  it('falla con un mensaje claro si falta la base de datos o hay valores inválidos', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
    expect(() => loadConfig({ ...base, TIMEFRAME: '2x' })).toThrow(/TIMEFRAME/);
    expect(() => loadConfig({ ...base, BACKFILL_FROM: 'ayer' })).toThrow(/BACKFILL_FROM/);
  });
});
