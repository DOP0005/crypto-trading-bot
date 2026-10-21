import { runBacktest } from '../src/backtest/engine';
import type { BacktestResult } from '../src/backtest/types';

const computeExposure = (r: BacktestResult) => r.equity.reduce((s, p) => s + p.weight, 0) / r.equity.length;
import { BuyAndHold } from '../src/backtest/strategies/buy-and-hold';
import type { BacktestConfig, Signal, Strategy, StrategyContext } from '../src/backtest/types';
import type { Candle } from '../src/market/types';
import { candle, HOUR, T0 } from './helpers';

const NO_COSTS: BacktestConfig = { initialCapital: 1000, feeRate: 0, slippageRate: 0, positionFraction: 1 };

/** Velas cuya apertura y cierre siguen una lista de precios (open = cierre anterior). */
function series(closes: number[]): Candle[] {
  return closes.map((close, i) => {
    const open = i === 0 ? close : (closes[i - 1] as number);
    return candle(T0 + i * HOUR, { open, close, high: Math.max(open, close), low: Math.min(open, close) });
  });
}

/** Estrategia guionizada: devuelve la señal indicada para cada índice de vela. */
class Scripted implements Strategy {
  readonly name = 'scripted';
  readonly params = {};
  readonly seen: Array<{ lastOpenTime: number; length: number; inPosition: boolean }> = [];
  constructor(
    private readonly script: Record<number, Signal>,
    readonly lookback = 1,
  ) {}
  decide(window: readonly Candle[], ctx: StrategyContext): Signal {
    const last = window[window.length - 1] as Candle;
    this.seen.push({ lastOpenTime: last.openTime, length: window.length, inPosition: ctx.inPosition });
    return this.script[(last.openTime - T0) / HOUR] ?? 'hold';
  }
}

describe('runBacktest', () => {
  it('decide al cierre de una vela y ejecuta en la apertura de la siguiente', () => {
    const candles = series([100, 110, 120, 130]);
    const result = runBacktest(candles, new Scripted({ 0: 'buy', 2: 'sell' }), NO_COSTS);

    expect(result.trades).toHaveLength(1);
    const t = result.trades[0]!;
    expect(t.entryTime).toBe(T0 + HOUR);
    expect(t.entryPrice).toBe(100); // apertura de la vela 1 = cierre de la 0
    expect(t.exitTime).toBe(T0 + 3 * HOUR);
    expect(t.exitPrice).toBe(120); // apertura de la vela 3
    expect(t.pnl).toBeCloseTo(200);
    expect(t.forcedExit).toBe(false);
  });

  it('la estrategia nunca ve velas futuras y recibe exactamente `lookback` velas', () => {
    const candles = series([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const strategy = new Scripted({}, 3);
    runBacktest(candles, strategy, NO_COSTS);

    // Decide en las velas 2..8 (en la última no tiene sentido decidir).
    expect(strategy.seen.map((s) => (s.lastOpenTime - T0) / HOUR)).toEqual([2, 3, 4, 5, 6, 7, 8]);
    expect(strategy.seen.every((s) => s.length === 3)).toBe(true);
  });

  it('cobra comisión y deslizamiento en la entrada y en la salida', () => {
    const candles = series([100, 100, 100, 100]);
    const config = { initialCapital: 1000, feeRate: 0.001, slippageRate: 0.0005, positionFraction: 1 };
    const result = runBacktest(candles, new Scripted({ 0: 'buy', 1: 'sell' }), config);

    const qty = (1000 - 1) / (100 * 1.0005);
    const gross = qty * 100 * 0.9995;
    const expectedFinal = gross * 0.999;
    const t = result.trades[0]!;
    expect(t.entryPrice).toBeCloseTo(100.05);
    expect(t.exitPrice).toBeCloseTo(99.95);
    expect(t.fees).toBeCloseTo(1 + gross * 0.001);
    expect(result.equity.at(-1)!.equity).toBeCloseTo(expectedFinal);
    // Con el precio plano, la operación solo puede perder: exactamente los costes.
    expect(t.pnl).toBeCloseTo(expectedFinal - 1000);
    expect(t.pnl).toBeLessThan(0);
  });

  it('cierra a la fuerza la posición abierta al final, con costes', () => {
    const candles = series([100, 100, 150]);
    const config = { ...NO_COSTS, feeRate: 0.01 };
    const result = runBacktest(candles, new Scripted({ 0: 'buy' }), config);

    const t = result.trades[0]!;
    expect(t.forcedExit).toBe(true);
    expect(t.exitPrice).toBe(150); // cierre de la última vela
    const expected = (990 / 100) * 150 * 0.99;
    expect(result.equity.at(-1)!.equity).toBeCloseTo(expected);
  });

  it('ignora señales incoherentes (vender sin posición, comprar dos veces)', () => {
    const candles = series([100, 100, 100, 100, 100]);
    const result = runBacktest(candles, new Scripted({ 0: 'sell', 1: 'buy', 2: 'buy', 3: 'sell' }), NO_COSTS);
    expect(result.trades).toHaveLength(1);
    expect(result.trades[0]!.entryTime).toBe(T0 + 2 * HOUR);
  });

  it('las velas previas a startTime solo sirven de calentamiento', () => {
    const candles = series([100, 100, 100, 100, 100, 100]);
    const strategy = new Scripted({ 1: 'buy', 3: 'buy' }, 2);
    const result = runBacktest(candles, strategy, NO_COSTS, T0 + 4 * HOUR);

    // La señal de la vela 1 queda fuera del periodo; la de la 3 se ejecuta en la 4, primera del periodo.
    expect(result.trades[0]!.entryTime).toBe(T0 + 4 * HOUR);
    expect(result.equity.map((p) => p.time)).toEqual([T0 + 4 * HOUR, T0 + 5 * HOUR]);
    // Primera decisión: cierre de la vela 3 (justo antes del periodo).
    expect(strategy.seen[0]!.lastOpenTime).toBe(T0 + 3 * HOUR);
  });

  it('invierte solo la fracción indicada y deja el resto en liquidez', () => {
    const candles = series([100, 100, 200]);
    const result = runBacktest(candles, new Scripted({ 0: 'buy' }), { ...NO_COSTS, positionFraction: 0.5 });
    // 500 en liquidez + 500 que se duplican.
    expect(result.equity.at(-1)!.equity).toBeCloseTo(1500);
  });

  it('comprar y aguantar sigue al precio desde la primera apertura', () => {
    const candles = series([100, 100, 50, 80, 120]);
    const result = runBacktest(candles, new BuyAndHold(), NO_COSTS);
    expect(result.trades).toHaveLength(1);
    expect(result.equity.map((p) => Math.round(p.equity))).toEqual([1000, 1000, 500, 800, 1200]);
    // En el mercado 4 de 5 velas, con todo el capital.
    expect(computeExposure(result)).toBeCloseTo(0.8);
  });

  it('rechaza configuraciones absurdas', () => {
    const candles = series([100, 100]);
    expect(() => runBacktest(candles, new BuyAndHold(), { ...NO_COSTS, positionFraction: 2 })).toThrow();
    expect(() => runBacktest(candles, new BuyAndHold(), { ...NO_COSTS, feeRate: -0.01 })).toThrow();
    expect(() => runBacktest(candles, new BuyAndHold(), { ...NO_COSTS, initialCapital: 0 })).toThrow();
  });

  it('procesa 50.000 velas en poco tiempo', () => {
    const closes = Array.from({ length: 50_000 }, (_, i) => 100 + 10 * Math.sin(i / 50));
    const candles = series(closes);
    const started = Date.now();
    runBacktest(candles, new Scripted({}, 200), NO_COSTS);
    expect(Date.now() - started).toBeLessThan(5000);
  });
});
