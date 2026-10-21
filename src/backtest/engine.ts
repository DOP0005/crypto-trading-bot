import type { Candle } from '../market/types';
import type { BacktestConfig, BacktestResult, EquityPoint, Fill, Signal, Strategy, Trade } from './types';

export const DEFAULT_CONFIG: BacktestConfig = {
  initialCapital: 1000,
  feeRate: 0.001,
  slippageRate: 0.0005,
  positionFraction: 1,
};

interface OpenTrade {
  entryTime: number;
  entryPrice: number;
  cost: number;
  entryFee: number;
}

/** Cartera simulada: liquidez + cantidad del activo, con costes en cada orden. */
class Portfolio {
  cash: number;
  quantity = 0;
  readonly fills: Fill[] = [];

  constructor(private readonly config: BacktestConfig) {
    this.cash = config.initialCapital;
  }

  equityAt(price: number): number {
    return this.cash + this.quantity * price;
  }

  weightAt(price: number): number {
    const equity = this.equityAt(price);
    return equity > 0 ? (this.quantity * price) / equity : 0;
  }

  /** Gasta `spend` de liquidez (comisión incluida). Devuelve la comisión pagada. */
  buy(time: number, marketPrice: number, spend: number): { price: number; fee: number; quantity: number } {
    const price = marketPrice * (1 + this.config.slippageRate);
    const fee = spend * this.config.feeRate;
    const quantity = (spend - fee) / price;
    this.cash -= spend;
    this.quantity += quantity;
    this.fills.push({ time, side: 'buy', quantity, price, value: quantity * price, fee });
    return { price, fee, quantity };
  }

  /** Vende `quantity` unidades. Devuelve lo cobrado (comisión descontada). */
  sell(time: number, marketPrice: number, quantity: number): { price: number; fee: number; proceeds: number } {
    const price = marketPrice * (1 - this.config.slippageRate);
    const gross = quantity * price;
    const fee = gross * this.config.feeRate;
    this.cash += gross - fee;
    this.quantity -= quantity;
    if (this.quantity < 1e-12) this.quantity = 0;
    this.fills.push({ time, side: 'sell', quantity, price, value: gross, fee });
    return { price, fee, proceeds: gross - fee };
  }
}

/**
 * Simula una estrategia long-only (activo o liquidez, sin apalancamiento) sobre velas ordenadas.
 *
 * Reglas que evitan engañarse:
 * - La estrategia decide al CIERRE de la vela i y la orden se ejecuta en la APERTURA de i+1.
 * - La estrategia solo ve las últimas `lookback` velas cerradas.
 * - Cada orden paga comisión y deslizamiento, también los reajustes parciales.
 * - Lo que quede invertido al final se vende al último precio, también con costes.
 *
 * @param startTime Las velas anteriores solo sirven de calentamiento para los indicadores:
 *                  no se opera ni se mide rendimiento antes de esta fecha.
 */
export function runBacktest(
  candles: readonly Candle[],
  strategy: Strategy,
  config: BacktestConfig = DEFAULT_CONFIG,
  startTime = Number.NEGATIVE_INFINITY,
): BacktestResult {
  validateConfig(config);
  const binary = typeof strategy.decide === 'function';
  if (binary === (typeof strategy.targetWeight === 'function')) {
    throw new Error(`La estrategia ${strategy.name} debe implementar decide() o targetWeight(), y solo uno`);
  }
  const mode = binary ? 'binary' : 'weighted';
  const n = candles.length;
  const startIdx = candles.findIndex((c) => c.openTime >= startTime);
  const portfolio = new Portfolio(config);
  const trades: Trade[] = [];
  const equity: EquityPoint[] = [];
  if (startIdx === -1) return { config, mode, trades, fills: portfolio.fills, equity };

  // Primera vela en cuyo cierre se puede decidir: hace falta historia suficiente,
  // y la ejecución (vela siguiente) tiene que caer dentro del periodo.
  const firstDecision = Math.max(strategy.lookback - 1, startIdx - 1, 0);

  let open: OpenTrade | null = null;
  let pendingSignal: Signal = 'hold';
  let pendingWeight: number | null = null;

  const closeTrade = (time: number, marketPrice: number, forcedExit: boolean) => {
    const t = open as OpenTrade;
    const qty = portfolio.quantity;
    const { price, fee, proceeds } = portfolio.sell(time, marketPrice, qty);
    trades.push({
      entryTime: t.entryTime,
      entryPrice: t.entryPrice,
      exitTime: time,
      exitPrice: price,
      quantity: qty,
      cost: t.cost,
      proceeds,
      pnl: proceeds - t.cost,
      returnPct: proceeds / t.cost - 1,
      fees: t.entryFee + fee,
      forcedExit,
    });
    open = null;
  };

  for (let i = firstDecision; i < n; i++) {
    const candle = candles[i] as Candle;

    // 1. Ejecutar al precio de apertura lo decidido en la vela anterior.
    if (binary) {
      if (pendingSignal === 'buy' && !open) {
        const spend = portfolio.cash * config.positionFraction;
        const { price, fee } = portfolio.buy(candle.openTime, candle.open, spend);
        open = { entryTime: candle.openTime, entryPrice: price, cost: spend, entryFee: fee };
      } else if (pendingSignal === 'sell' && open) {
        closeTrade(candle.openTime, candle.open, false);
      }
      pendingSignal = 'hold';
    } else if (pendingWeight !== null) {
      rebalance(portfolio, candle, pendingWeight);
      pendingWeight = null;
    }

    // 2. Valorar la cartera al cierre.
    if (i >= startIdx) {
      equity.push({ time: candle.openTime, equity: portfolio.equityAt(candle.close), weight: portfolio.weightAt(candle.close) });
    }

    // 3. Decidir para la vela siguiente (no tiene sentido en la última).
    if (i < n - 1) {
      const window = candles.slice(i - strategy.lookback + 1, i + 1);
      const ctx = { inPosition: portfolio.quantity > 0, weight: portfolio.weightAt(candle.close) };
      if (binary) {
        const signal = strategy.decide!(window, ctx);
        if ((signal === 'buy' && !open) || (signal === 'sell' && open)) pendingSignal = signal;
      } else {
        const w = strategy.targetWeight!(window, ctx);
        if (w !== null) {
          if (!(w >= 0 && w <= 1)) throw new Error(`${strategy.name} pidió un peso fuera de [0, 1]: ${w}`);
          pendingWeight = w;
        }
      }
    }
  }

  // Liquidar lo que quede, con costes, al último cierre.
  if (portfolio.quantity > 0) {
    const last = candles[n - 1] as Candle;
    if (binary && open) closeTrade(last.openTime, last.close, true);
    else portfolio.sell(last.openTime, last.close, portfolio.quantity);
    const lastPoint = equity[equity.length - 1];
    if (lastPoint) lastPoint.equity = portfolio.cash;
  }

  return { config, mode, trades, fills: portfolio.fills, equity };
}

/** Lleva la cartera al peso objetivo, valorando a la apertura. Ignora diferencias ínfimas. */
function rebalance(portfolio: Portfolio, candle: Candle, target: number): void {
  const equity = portfolio.equityAt(candle.open);
  const delta = target * equity - portfolio.quantity * candle.open;
  if (Math.abs(delta) < equity * 1e-6) return;
  if (delta > 0) {
    const spend = Math.min(delta, portfolio.cash);
    if (spend > 0) portfolio.buy(candle.openTime, candle.open, spend);
  } else {
    const quantity = Math.min(portfolio.quantity, -delta / candle.open);
    if (quantity > 0) portfolio.sell(candle.openTime, candle.open, quantity);
  }
}

function validateConfig(c: BacktestConfig): void {
  if (!(c.initialCapital > 0)) throw new Error('initialCapital debe ser > 0');
  if (c.feeRate < 0 || c.feeRate >= 0.1) throw new Error('feeRate fuera de rango (0 a 0.1)');
  if (c.slippageRate < 0 || c.slippageRate >= 0.1) throw new Error('slippageRate fuera de rango (0 a 0.1)');
  if (!(c.positionFraction > 0 && c.positionFraction <= 1)) throw new Error('positionFraction debe estar entre 0 y 1');
}
