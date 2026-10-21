import { LocationBlockedError } from '../src/market/errors';
import { probeExchange } from '../src/market/probe';
import type { MarketDataSource } from '../src/market/types';
import { FakeSource, HOUR, T0 } from './helpers';

describe('probeExchange', () => {
  const now = T0 + 1000 * HOUR;

  it('informa desde cuándo hay histórico y la última vela', async () => {
    const source = new FakeSource(T0 + 10 * HOUR, now);
    const result = await probeExchange(source, 'BTC/USDT', '1h', T0, now);
    expect(result).toMatchObject({ exchange: 'fake', status: 'ok', historyFrom: T0 + 10 * HOUR, latest: now - HOUR });
  });

  it('marca como bloqueado un exchange que rechaza la ubicación', async () => {
    const source: MarketDataSource = {
      exchangeId: 'binance',
      fetchCandles: async () => {
        throw new LocationBlockedError('binance', 'HTTP 451');
      },
    };
    expect(await probeExchange(source, 'BTC/USDT', '1h', T0, now)).toMatchObject({ status: 'bloqueado' });
  });

  it('marca como error otros fallos', async () => {
    const source: MarketDataSource = {
      exchangeId: 'x',
      fetchCandles: async () => {
        throw new Error('does not have market symbol BTC/USDT');
      },
    };
    expect(await probeExchange(source, 'BTC/USDT', '1h', T0, now)).toMatchObject({ status: 'error' });
  });

  it('responder sin velas recientes no cuenta como ok', async () => {
    const source = new FakeSource(T0, T0 + 10 * HOUR);
    expect(await probeExchange(source, 'BTC/USDT', '1h', T0, now)).toMatchObject({ status: 'error' });
  });
});
