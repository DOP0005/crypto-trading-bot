import type { BacktestResult } from './types';

const YEAR_MS = 365.25 * 86_400_000;

export interface Metrics {
  initialCapital: number;
  finalEquity: number;
  /** Rendimiento total del periodo (0.25 = +25 %). */
  totalReturn: number;
  /** Rendimiento anualizado compuesto. */
  cagr: number;
  /** Peor caída desde un máximo previo (0.3 = −30 %). */
  maxDrawdown: number;
  /** Sharpe anualizado sobre rendimientos por vela, tasa libre de riesgo 0. */
  sharpe: number;
  /** Operaciones de ida y vuelta (todo o nada) u órdenes de reajuste (modo gradual). */
  trades: number;
  /** % de operaciones ganadoras. NaN en modo gradual, donde no hay operaciones de ida y vuelta. */
  winRate: number;
  avgWin: number;
  avgLoss: number;
  /** Ganancias brutas / pérdidas brutas. >1 significa que gana más de lo que pierde. */
  profitFactor: number;
  /** Fracción media del patrimonio invertida (1 = siempre todo dentro). */
  exposure: number;
  feesPaid: number;
  years: number;
}

export function computeMetrics(result: BacktestResult, timeframeMs: number): Metrics {
  const { equity, trades, config } = result;
  const initial = config.initialCapital;
  const final = equity.length ? (equity[equity.length - 1] as { equity: number }).equity : initial;
  const years = equity.length ? (equity.length * timeframeMs) / YEAR_MS : 0;
  const totalReturn = final / initial - 1;

  let peak = initial;
  let maxDrawdown = 0;
  for (const p of equity) {
    peak = Math.max(peak, p.equity);
    maxDrawdown = Math.max(maxDrawdown, 1 - p.equity / peak);
  }

  const returns: number[] = [];
  let prev = initial;
  for (const p of equity) {
    returns.push(p.equity / prev - 1);
    prev = p.equity;
  }
  const mean = returns.reduce((s, r) => s + r, 0) / (returns.length || 1);
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length > 1 ? returns.length - 1 : 1);
  const std = Math.sqrt(variance);
  const barsPerYear = YEAR_MS / timeframeMs;
  const sharpe = std > 0 ? (mean / std) * Math.sqrt(barsPerYear) : 0;

  const weighted = result.mode === 'weighted';
  const wins = trades.filter((t) => t.pnl > 0);
  const losses = trades.filter((t) => t.pnl <= 0);
  const grossWin = wins.reduce((s, t) => s + t.pnl, 0);
  const grossLoss = -losses.reduce((s, t) => s + t.pnl, 0);

  return {
    initialCapital: initial,
    finalEquity: final,
    totalReturn,
    cagr: years > 0 && final > 0 ? (final / initial) ** (1 / years) - 1 : 0,
    maxDrawdown,
    sharpe,
    trades: weighted ? result.fills.length : trades.length,
    winRate: weighted ? Number.NaN : trades.length ? wins.length / trades.length : 0,
    avgWin: weighted ? Number.NaN : wins.length ? wins.reduce((s, t) => s + t.returnPct, 0) / wins.length : 0,
    avgLoss: weighted ? Number.NaN : losses.length ? losses.reduce((s, t) => s + t.returnPct, 0) / losses.length : 0,
    profitFactor: weighted
      ? Number.NaN
      : grossLoss > 0
        ? grossWin / grossLoss
        : grossWin > 0
          ? Number.POSITIVE_INFINITY
          : 0,
    exposure: equity.length ? equity.reduce((s, p) => s + p.weight, 0) / equity.length : 0,
    feesPaid: result.fills.reduce((s, f) => s + f.fee, 0),
    years,
  };
}
