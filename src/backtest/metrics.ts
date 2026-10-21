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
  trades: number;
  winRate: number;
  avgWin: number;
  avgLoss: number;
  /** Ganancias brutas / pérdidas brutas. >1 significa que gana más de lo que pierde. */
  profitFactor: number;
  /** Fracción del tiempo con posición abierta. */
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
    trades: trades.length,
    winRate: trades.length ? wins.length / trades.length : 0,
    avgWin: wins.length ? wins.reduce((s, t) => s + t.returnPct, 0) / wins.length : 0,
    avgLoss: losses.length ? losses.reduce((s, t) => s + t.returnPct, 0) / losses.length : 0,
    profitFactor: grossLoss > 0 ? grossWin / grossLoss : grossWin > 0 ? Number.POSITIVE_INFINITY : 0,
    exposure: equity.length ? result.barsInMarket / equity.length : 0,
    feesPaid: trades.reduce((s, t) => s + t.fees, 0),
    years,
  };
}
