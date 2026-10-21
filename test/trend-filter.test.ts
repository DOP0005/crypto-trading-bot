import { runBacktest } from '../src/backtest/engine';
import { createStrategy } from '../src/backtest/strategies';
import { TrendFilter } from '../src/backtest/strategies/trend-filter';
import type { Candle } from '../src/market/types';
import { candle, HOUR, T0 } from './helpers';

function series(closes: number[]): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : (closes[i - 1] as number);
    return candle(T0 + i * HOUR, { open, close, high: Math.max(open, close), low: Math.min(open, close) });
  });
}

const window = (closes: number[]) => series(closes);
const NO_COSTS = { initialCapital: 1000, feeRate: 0, slippageRate: 0, positionFraction: 1 };

describe('TrendFilter', () => {
  const tf = new TrendFilter({ period: 4, band: 0.05 });

  it('compra solo si el cierre supera la media más la banda', () => {
    // media de [100,100,100,104] = 101; umbral 106.05
    expect(tf.decide!(window([100, 100, 100, 104]), { inPosition: false, weight: 0 })).toBe('hold');
    // media de [100,100,100,120] = 105; umbral 110.25
    expect(tf.decide!(window([100, 100, 100, 120]), { inPosition: false, weight: 0 })).toBe('buy');
  });

  it('vende solo si el cierre cae por debajo de la media menos la banda', () => {
    // media 99; umbral 94.05
    expect(tf.decide!(window([100, 100, 100, 96]), { inPosition: true, weight: 1 })).toBe('hold');
    // media 95; umbral 90.25
    expect(tf.decide!(window([100, 100, 100, 80]), { inPosition: true, weight: 1 })).toBe('sell');
  });

  it('la banda evita operar en un mercado lateral', () => {
    const choppy = Array.from({ length: 200 }, (_, i) => 100 + (i % 2 === 0 ? 1 : -1));
    const withBand = runBacktest(series(choppy), new TrendFilter({ period: 10, band: 0.02 }), NO_COSTS);
    const noBand = runBacktest(series(choppy), new TrendFilter({ period: 10, band: 0 }), NO_COSTS);
    expect(withBand.trades).toHaveLength(0);
    expect(noBand.trades.length).toBeGreaterThan(50);
  });

  it('esquiva un desplome: sale al caer y no sufre toda la bajada', () => {
    const closes = [
      ...Array.from({ length: 30 }, (_, i) => 100 + i * 2), // subida hasta 158
      ...Array.from({ length: 40 }, (_, i) => 158 - i * 3), // desplome hasta 41
    ];
    const result = runBacktest(series(closes), new TrendFilter({ period: 10, band: 0.01 }), NO_COSTS);
    const final = result.equity.at(-1)!.equity;
    const buyAndHoldFinal = 1000 * (closes.at(-1)! / closes[0]!);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.forcedExit).toBe(false);
    expect(final).toBeGreaterThan(buyAndHoldFinal * 2);
  });

  it('valida parámetros y usa valores por defecto', () => {
    expect(new TrendFilter().params).toEqual({ period: 200, band: 0.01 });
    expect(new TrendFilter({ period: 50 }).lookback).toBe(50);
    expect(() => new TrendFilter({ period: 1 })).toThrow();
    expect(() => new TrendFilter({ period: 10.5 })).toThrow();
    expect(() => new TrendFilter({ band: -0.1 })).toThrow();
    expect(() => new TrendFilter({ periodo: 50 })).toThrow(/no reconoce/);
  });

  it('está registrada por nombre', () => {
    expect(createStrategy('trend-filter', { period: 100 }).name).toBe('trend-filter');
  });
});
