import { runBacktest } from '../src/backtest/engine';
import { computeMetrics } from '../src/backtest/metrics';
import type { Strategy, StrategyContext } from '../src/backtest/types';
import { realizedVolatility, VolTarget } from '../src/backtest/strategies/vol-target';
import type { Candle } from '../src/market/types';
import { candle, HOUR, T0 } from './helpers';

const DAY = 24 * HOUR;
const NO_COSTS = { initialCapital: 1000, feeRate: 0, slippageRate: 0, positionFraction: 1 };

function series(closes: number[], step = HOUR): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : (closes[i - 1] as number);
    return candle(T0 + i * step, { open, close, high: Math.max(open, close), low: Math.min(open, close) });
  });
}

/** Estrategia gradual guionizada: peso objetivo por índice de vela. */
class ScriptedWeights implements Strategy {
  readonly name = 'scripted-weights';
  readonly params = {};
  readonly lookback = 1;
  readonly seen: StrategyContext[] = [];
  constructor(private readonly script: Record<number, number>) {}
  targetWeight(window: readonly Candle[], ctx: StrategyContext): number | null {
    this.seen.push(ctx);
    return this.script[((window[0] as Candle).openTime - T0) / HOUR] ?? null;
  }
}

describe('motor en modo gradual', () => {
  it('reajusta al peso objetivo en la apertura siguiente', () => {
    const candles = series([100, 100, 200, 200, 200]);
    const result = runBacktest(candles, new ScriptedWeights({ 0: 0.5, 2: 0.5 }), NO_COSTS);

    expect(result.mode).toBe('weighted');
    expect(result.trades).toEqual([]);
    // Vela 1: compra 500 a 100 → 5 unidades. Vela 2 cierra a 200: 500 + 1000 = 1500, peso 2/3.
    expect(result.equity[2]).toMatchObject({ equity: 1500 });
    expect(result.equity[2]!.weight).toBeCloseTo(2 / 3);
    // Vela 3: vuelve al 50 % vendiendo 1,25 unidades a 200.
    expect(result.fills.map((f) => [f.side, f.quantity])).toEqual([
      ['buy', 5],
      ['sell', 1.25],
      ['sell', 3.75], // liquidación final
    ]);
    expect(result.equity[3]!.weight).toBeCloseTo(0.5);
    expect(result.equity.at(-1)!.equity).toBeCloseTo(1500);
  });

  it('cada reajuste paga comisión y deslizamiento', () => {
    const candles = series([100, 100, 100, 100]);
    const config = { initialCapital: 1000, feeRate: 0.001, slippageRate: 0.0005, positionFraction: 1 };
    const result = runBacktest(candles, new ScriptedWeights({ 0: 1, 1: 0.5 }), config);

    const qty = 999 / 100.05;
    expect(result.fills[0]!.quantity).toBeCloseTo(qty);
    expect(result.fills[0]!.fee).toBeCloseTo(1);
    // Con el precio plano, todo lo que se pierde son costes: el resultado final queda por debajo de 1000.
    const final = result.equity.at(-1)!.equity;
    expect(final).toBeLessThan(1000);
    expect(final).toBeGreaterThan(997);
    expect(computeMetrics(result, HOUR).feesPaid).toBeCloseTo(result.fills.reduce((s, f) => s + f.fee, 0));
  });

  it('la estrategia recibe el peso actual para decidir', () => {
    const strategy = new ScriptedWeights({ 0: 1 });
    runBacktest(series([100, 100, 150, 150]), strategy, NO_COSTS);
    expect(strategy.seen.map((c) => Number(c.weight.toFixed(3)))).toEqual([0, 1, 1]);
    expect(strategy.seen[1]!.inPosition).toBe(true);
  });

  it('null significa no tocar nada', () => {
    const result = runBacktest(series([100, 100, 100]), new ScriptedWeights({}), NO_COSTS);
    expect(result.fills).toEqual([]);
    expect(result.equity.every((p) => p.weight === 0 && p.equity === 1000)).toBe(true);
  });

  it('rechaza pesos fuera de [0, 1] y estrategias ambiguas', () => {
    expect(() => runBacktest(series([100, 100]), new ScriptedWeights({ 0: 1.5 }), NO_COSTS)).toThrow(/fuera de/);
    const both: Strategy = { name: 'x', params: {}, lookback: 1, decide: () => 'hold', targetWeight: () => null };
    const none: Strategy = { name: 'y', params: {}, lookback: 1 };
    expect(() => runBacktest(series([100, 100]), both, NO_COSTS)).toThrow(/solo uno/);
    expect(() => runBacktest(series([100, 100]), none, NO_COSTS)).toThrow(/solo uno/);
  });
});

describe('realizedVolatility', () => {
  it('serie sin movimiento → 0', () => {
    expect(realizedVolatility(series([100, 100, 100, 100], DAY))).toBe(0);
  });

  it('anualiza según la temporalidad de las velas', () => {
    // Alterna +1 % y −1 % (en log): desviación diaria conocida.
    const closes = [100];
    for (let i = 0; i < 40; i++) closes.push(closes[i]! * Math.exp(i % 2 === 0 ? 0.01 : -0.01));
    const daily = realizedVolatility(series(closes, DAY));
    const returns = Array.from({ length: 40 }, (_, i) => (i % 2 === 0 ? 0.01 : -0.01));
    const mean = 0;
    const std = Math.sqrt(returns.reduce((s, r) => s + (r - mean) ** 2, 0) / 39);
    expect(daily).toBeCloseTo(std * Math.sqrt(365.25), 6);
    // Las mismas variaciones cada hora implican mucha más volatilidad anual.
    expect(realizedVolatility(series(closes, HOUR))).toBeCloseTo(daily * Math.sqrt(24), 6);
  });
});

describe('VolTarget', () => {
  /** Precios diarios con volatilidad diaria `sigma` (alternando subidas y bajadas). */
  const choppy = (n: number, sigma: number, start = 100) => {
    const closes = [start];
    for (let i = 0; i < n; i++) closes.push(closes[i]! * Math.exp(i % 2 === 0 ? sigma : -sigma));
    return closes;
  };

  it('peso = objetivo / volatilidad, con máximo del 100 %', () => {
    const vt = new VolTarget({ vol: 20, target: 0.5, threshold: 0 });
    const calm = series(choppy(20, 0.005), DAY); // ~9,5 % anual
    const wild = series(choppy(20, 0.05), DAY); // ~95 % anual
    expect(vt.desiredWeight(calm)).toBe(1);
    expect(vt.desiredWeight(wild)).toBeCloseTo(0.5 / realizedVolatility(wild), 6);
    expect(vt.desiredWeight(wild)).toBeLessThan(0.6);
  });

  it('no reajusta si el cambio es menor que el umbral', () => {
    const vt = new VolTarget({ vol: 20, target: 0.5, threshold: 0.1 });
    const wild = series(choppy(20, 0.05), DAY);
    const desired = vt.desiredWeight(wild);
    expect(vt.targetWeight(wild, { inPosition: true, weight: desired + 0.05 })).toBeNull();
    expect(vt.targetWeight(wild, { inPosition: true, weight: desired + 0.2 })).toBeCloseTo(desired);
  });

  it('reduce la exposición cuando el mercado se agita', () => {
    const closes = [...choppy(60, 0.005), ...choppy(60, 0.06).slice(1).map((c) => c * 1.0)];
    const result = runBacktest(series(closes, DAY), new VolTarget({ vol: 20, target: 0.4, threshold: 0.1 }), NO_COSTS);
    const calmWeight = result.equity[40]!.weight;
    const wildWeight = result.equity.at(-5)!.weight;
    expect(calmWeight).toBeGreaterThan(0.95);
    expect(wildWeight).toBeLessThan(0.5);
  });

  it('valida parámetros', () => {
    expect(new VolTarget().params).toEqual({ vol: 30, target: 0.5, threshold: 0.1 });
    expect(new VolTarget({ vol: 30 }).lookback).toBe(31);
    expect(() => new VolTarget({ vol: 2 })).toThrow();
    expect(() => new VolTarget({ target: 0 })).toThrow();
    expect(() => new VolTarget({ threshold: 1 })).toThrow();
    expect(() => new VolTarget({ objetivo: 0.5 })).toThrow(/no reconoce/);
  });
});
