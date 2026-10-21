import { computeMetrics } from '../src/backtest/metrics';
import { verdict } from '../src/backtest/runner';
import type { BacktestResult, Trade } from '../src/backtest/types';
import { HOUR, T0 } from './helpers';

const config = { initialCapital: 1000, feeRate: 0, slippageRate: 0, positionFraction: 1 };

function trade(pnl: number, cost = 1000): Trade {
  return {
    entryTime: T0,
    entryPrice: 1,
    exitTime: T0 + HOUR,
    exitPrice: 1,
    quantity: 1,
    cost,
    proceeds: cost + pnl,
    pnl,
    returnPct: pnl / cost,
    fees: 1,
    forcedExit: false,
  };
}

function result(equities: number[], trades: Trade[] = [], barsInMarket = 0): BacktestResult {
  return { config, trades, barsInMarket, equity: equities.map((equity, i) => ({ time: T0 + i * HOUR, equity })) };
}

describe('computeMetrics', () => {
  it('rendimiento total y peor caída', () => {
    const m = computeMetrics(result([1000, 1200, 900, 1100, 1500]), HOUR);
    expect(m.totalReturn).toBeCloseTo(0.5);
    expect(m.maxDrawdown).toBeCloseTo(0.25); // de 1200 a 900
    expect(m.finalEquity).toBe(1500);
  });

  it('la caída se mide también contra el capital inicial', () => {
    expect(computeMetrics(result([800, 900]), HOUR).maxDrawdown).toBeCloseTo(0.2);
  });

  it('estadísticas de operaciones', () => {
    const m = computeMetrics(result([1000, 1000], [trade(100), trade(50), trade(-30), trade(-20)]), HOUR);
    expect(m.trades).toBe(4);
    expect(m.winRate).toBe(0.5);
    expect(m.avgWin).toBeCloseTo(0.075);
    expect(m.avgLoss).toBeCloseTo(-0.025);
    expect(m.profitFactor).toBeCloseTo(3);
    expect(m.feesPaid).toBe(4);
  });

  it('CAGR: duplicar en un año ≈ 100 % anual', () => {
    const bars = Math.round((365.25 * 24 * HOUR) / HOUR);
    const equities = Array.from({ length: bars }, (_, i) => 1000 * 2 ** ((i + 1) / bars));
    const m = computeMetrics(result(equities), HOUR);
    expect(m.years).toBeCloseTo(1, 2);
    expect(m.cagr).toBeCloseTo(1, 2);
  });

  it('exposición = fracción del tiempo en el mercado', () => {
    expect(computeMetrics(result([1000, 1000, 1000, 1000], [], 1), HOUR).exposure).toBe(0.25);
  });

  it('sin operaciones ni volatilidad no inventa números', () => {
    const m = computeMetrics(result([1000, 1000, 1000]), HOUR);
    expect(m).toMatchObject({ totalReturn: 0, maxDrawdown: 0, sharpe: 0, trades: 0, winRate: 0, profitFactor: 0 });
  });

  it('profit factor infinito si nunca pierde', () => {
    expect(computeMetrics(result([1000, 1100], [trade(100)]), HOUR).profitFactor).toBe(Number.POSITIVE_INFINITY);
  });
});

describe('verdict', () => {
  const base = computeMetrics(result([1000, 1000]), HOUR);

  it('avisa si hay pocas operaciones', () => {
    const lines = verdict({ ...base, trades: 5, totalReturn: 0.5, sharpe: 2 }, { ...base, totalReturn: 0.1, sharpe: 1 });
    expect(lines[0]).toMatch(/Solo 5 operaciones/);
  });

  it('dice claramente cuando no supera a comprar y aguantar', () => {
    const lines = verdict(
      { ...base, trades: 100, totalReturn: 0.1, sharpe: 0.5, maxDrawdown: 0.4, profitFactor: 0.8 },
      { ...base, totalReturn: 1, sharpe: 1, maxDrawdown: 0.5 },
    );
    expect(lines.join(' ')).toMatch(/NO supera/);
    expect(lines.join(' ')).toMatch(/Profit factor < 1/);
  });

  it('reconoce el caso de menos rendimiento pero menos riesgo', () => {
    const lines = verdict(
      { ...base, trades: 100, totalReturn: 0.5, sharpe: 1.5, maxDrawdown: 0.2, profitFactor: 1.4 },
      { ...base, totalReturn: 1, sharpe: 1, maxDrawdown: 0.5 },
    );
    expect(lines.join(' ')).toMatch(/caídas menores/);
  });

  it('si no gana pero cae menos, lo dice', () => {
    const lines = verdict(
      { ...base, trades: 50, totalReturn: 0.4, sharpe: 0.9, maxDrawdown: 0.57, profitFactor: 2 },
      { ...base, totalReturn: 0.7, sharpe: 1.1, maxDrawdown: 0.67 },
    );
    expect(lines.join(' ')).toMatch(/peor caída es 10\.0 puntos menor/);
  });

  it('sin operaciones no hay nada que valorar', () => {
    expect(verdict(base, base)).toEqual(['La estrategia no hizo ninguna operación en este periodo.']);
  });
});
