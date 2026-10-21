import { runBacktest } from '../src/backtest/engine';
import { resolvePeriod, TEST_START, touchesTest } from '../src/backtest/periods';
import { compareWithBenchmark } from '../src/backtest/runner';
import { createStrategy, parseParams } from '../src/backtest/strategies';
import { SmaCross } from '../src/backtest/strategies/sma-cross';
import type { Candle } from '../src/market/types';
import { candle, HOUR, T0 } from './helpers';

function series(closes: number[]): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : (closes[i - 1] as number);
    return candle(T0 + i * HOUR, { open, close, high: Math.max(open, close), low: Math.min(open, close) });
  });
}

const NO_COSTS = { initialCapital: 1000, feeRate: 0, slippageRate: 0, positionFraction: 1 };

describe('SmaCross', () => {
  it('compra al cruzar al alza y vende al cruzar a la baja', () => {
    // Plano, subida, bajada: un cruce alcista y uno bajista.
    const closes = [...Array(10).fill(100), ...Array.from({ length: 10 }, (_, i) => 101 + i), ...Array.from({ length: 15 }, (_, i) => 109 - 2 * i)];
    const result = runBacktest(series(closes), new SmaCross({ fast: 2, slow: 5 }), NO_COSTS);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.forcedExit).toBe(false);
    expect(result.trades[0]!.entryTime).toBeGreaterThan(T0 + 9 * HOUR);
  });

  it('valida los parámetros', () => {
    expect(() => new SmaCross({ fast: 50, slow: 20 })).toThrow();
    expect(() => new SmaCross({ fast: 1.5, slow: 20 })).toThrow();
    expect(() => new SmaCross({ fats: 10 })).toThrow(/no reconoce/);
    expect(new SmaCross().params).toEqual({ fast: 20, slow: 50 });
    expect(new SmaCross({ slow: 100 }).lookback).toBe(101);
  });
});

describe('registro de estrategias', () => {
  it('parsea parámetros', () => {
    expect(parseParams('fast=10, slow=30')).toEqual({ fast: 10, slow: 30 });
    expect(parseParams(undefined)).toEqual({});
    expect(() => parseParams('fast=abc')).toThrow();
    expect(() => parseParams('fast')).toThrow();
  });

  it('crea estrategias por nombre', () => {
    expect(createStrategy('sma-cross', { fast: 5, slow: 10 }).name).toBe('sma-cross');
    expect(() => createStrategy('magia', {})).toThrow(/desconocida/);
  });
});

describe('periodos', () => {
  const now = Date.UTC(2026, 9, 21);

  it('train termina justo donde empieza el examen', () => {
    const train = resolvePeriod('train', undefined, undefined, now);
    expect(train.to).toBe(TEST_START);
    expect(touchesTest(train)).toBe(false);
  });

  it('test y all tocan el examen', () => {
    expect(touchesTest(resolvePeriod('test', undefined, undefined, now))).toBe(true);
    expect(touchesTest(resolvePeriod('all', undefined, undefined, now))).toBe(true);
  });

  it('un rango personalizado que entra en 2025 cuenta como examen', () => {
    expect(touchesTest(resolvePeriod('train', '2024-06-01', '2025-02-01', now))).toBe(true);
    expect(touchesTest(resolvePeriod('train', '2022-01-01', '2023-01-01', now))).toBe(false);
  });

  it('rechaza periodos inválidos', () => {
    expect(() => resolvePeriod('mañana')).toThrow();
    expect(() => resolvePeriod('train', '2024-01-01', '2023-01-01')).toThrow();
    expect(() => resolvePeriod('train', 'ayer')).toThrow();
  });
});

describe('compareWithBenchmark', () => {
  it('estrategia y referencia usan exactamente el mismo periodo', () => {
    const closes = Array.from({ length: 200 }, (_, i) => 100 + 10 * Math.sin(i / 10));
    const candles = series(closes);
    const period = { name: 'custom' as const, from: T0 + 60 * HOUR, to: T0 + 180 * HOUR };
    const { strategy, benchmark } = compareWithBenchmark(candles, new SmaCross({ fast: 5, slow: 20 }), NO_COSTS, period, HOUR);

    expect(strategy.result.equity[0]!.time).toBe(period.from);
    expect(benchmark.result.equity[0]!.time).toBe(period.from);
    expect(strategy.result.equity.at(-1)!.time).toBe(T0 + 179 * HOUR);
    expect(benchmark.result.equity).toHaveLength(120);
  });
});

describe('compareWithBenchmark sin historia suficiente para calentar', () => {
  it('la referencia empieza cuando la estrategia puede operar, no antes', () => {
    const closes = Array.from({ length: 100 }, (_, i) => 100 + i);
    const candles = series(closes);
    const period = { name: 'custom' as const, from: T0, to: T0 + 100 * HOUR };
    const { strategy, benchmark, effectiveFrom } = compareWithBenchmark(candles, new SmaCross({ fast: 5, slow: 30 }), NO_COSTS, period, HOUR);

    // lookback 31: primera decisión al cierre de la vela 30, primera ejecución en la 31.
    expect(effectiveFrom).toBe(T0 + 31 * HOUR);
    expect(benchmark.result.equity[0]!.time).toBe(effectiveFrom);
    expect(strategy.result.equity[0]!.time).toBe(effectiveFrom);
    // Comprar y aguantar decide al cierre de la 30 y entra en la apertura de la 31: misma salida que la estrategia.
    expect(benchmark.result.trades[0]!.entryTime).toBe(effectiveFrom);
  });

  it('sin velas suficientes no hay comparación posible', () => {
    const candles = series([100, 101, 102]);
    const period = { name: 'custom' as const, from: T0, to: T0 + 3 * HOUR };
    expect(compareWithBenchmark(candles, new SmaCross({ fast: 2, slow: 5 }), NO_COSTS, period, HOUR).effectiveFrom).toBe(Infinity);
  });
});
