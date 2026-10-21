import * as ccxt from 'ccxt';
import { CcxtMarketDataSource } from '../src/market/ccxt-source';
import { classifyError, LocationBlockedError, shortMessage } from '../src/market/errors';

// Mensaje real recibido de Binance desde Cuba.
const BINANCE_451 = `binance GET https://api.binance.com/api/v3/exchangeInfo 451 Unavailable For Legal Reasons {
  "code": 0,
  "msg": "Service unavailable from a restricted location according to 'b. Eligibility' in https://www.binance.com/en/terms."
}`;

describe('classifyError', () => {
  it('el 451 de Binance es un bloqueo, aunque ccxt lo modele como error de red', () => {
    expect(classifyError(new ccxt.ExchangeNotAvailable(BINANCE_451))).toBe('blocked');
  });

  it('reconoce otros bloqueos geográficos', () => {
    expect(classifyError(new ccxt.ExchangeNotAvailable('403 Forbidden: not available in your region'))).toBe('blocked');
    expect(classifyError(new Error('This service is not available in your country'))).toBe('blocked');
  });

  it('un timeout o una caída de red son pasajeros', () => {
    expect(classifyError(new ccxt.RequestTimeout('binance GET ... request timed out (10000 ms)'))).toBe('transient');
    expect(classifyError(new ccxt.NetworkError('fetch failed: ECONNRESET'))).toBe('transient');
  });

  it('un par inexistente es definitivo', () => {
    expect(classifyError(new ccxt.BadSymbol('binance does not have market symbol FOO/BAR'))).toBe('fatal');
  });
});

describe('shortMessage', () => {
  it('quita el JSON del final y deja la primera línea', () => {
    expect(shortMessage(new Error(BINANCE_451))).toBe(
      'binance GET https://api.binance.com/api/v3/exchangeInfo 451 Unavailable For Legal Reasons',
    );
  });
});

describe('CcxtMarketDataSource', () => {
  function sourceWith(fetch: jest.Mock, maxRetries = 2) {
    const source = new CcxtMarketDataSource('binance', { maxRetries });
    (source as unknown as { exchange: { fetchOHLCV: jest.Mock } }).exchange.fetchOHLCV = fetch;
    return source;
  }

  it('no reintenta un bloqueo geográfico', async () => {
    const fetch = jest.fn().mockRejectedValue(new ccxt.ExchangeNotAvailable(BINANCE_451));
    await expect(sourceWith(fetch).fetchCandles('BTC/USDT', '1h', 0, 10)).rejects.toBeInstanceOf(LocationBlockedError);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('reintenta fallos pasajeros y luego devuelve las velas', async () => {
    jest.useFakeTimers();
    try {
      const fetch = jest
        .fn()
        .mockRejectedValueOnce(new ccxt.RequestTimeout('timed out'))
        .mockResolvedValueOnce([[0, 1, 2, 0.5, 1.5, 10]]);
      const promise = sourceWith(fetch).fetchCandles('BTC/USDT', '1h', 0, 10);
      await jest.advanceTimersByTimeAsync(2000);
      await expect(promise).resolves.toEqual([
        { exchange: 'binance', symbol: 'BTC/USDT', timeframe: '1h', openTime: 0, open: 1, high: 2, low: 0.5, close: 1.5, volume: 10 },
      ]);
      expect(fetch).toHaveBeenCalledTimes(2);
    } finally {
      jest.useRealTimers();
    }
  });

  it('se rinde tras agotar los reintentos', async () => {
    const fetch = jest.fn().mockRejectedValue(new ccxt.NetworkError('ECONNRESET'));
    await expect(sourceWith(fetch, 0).fetchCandles('BTC/USDT', '1h', 0, 10)).rejects.toThrow('ECONNRESET');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('rechaza exchanges que no existen en ccxt', () => {
    expect(() => new CcxtMarketDataSource('noexiste')).toThrow(/desconocido/);
  });
});
