import type { Candle } from '../market/types';
import type { BacktestConfig, BacktestResult, EquityPoint, Signal, Strategy, Trade } from './types';

export const DEFAULT_CONFIG: BacktestConfig = {
  initialCapital: 1000,
  feeRate: 0.001,
  slippageRate: 0.0005,
  positionFraction: 1,
};

interface OpenPosition {
  entryTime: number;
  entryPrice: number;
  quantity: number;
  cost: number;
  entryFee: number;
}

/**
 * Simula una estrategia long-only (compra o liquidez) sobre velas ordenadas.
 *
 * Reglas que evitan engañarse:
 * - La estrategia decide al CIERRE de la vela i y la orden se ejecuta en la APERTURA de i+1.
 * - La estrategia solo ve las últimas `lookback` velas cerradas.
 * - Cada operación paga comisión y deslizamiento en la entrada y en la salida.
 * - Una posición abierta al final se cierra al último precio, también con costes.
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
  const n = candles.length;
  const startIdx = candles.findIndex((c) => c.openTime >= startTime);
  const trades: Trade[] = [];
  const equity: EquityPoint[] = [];
  if (startIdx === -1) return { config, trades, equity, barsInMarket: 0 };

  // Primera vela en cuyo cierre se puede decidir: hace falta historia suficiente,
  // y la ejecución (vela siguiente) tiene que caer dentro del periodo.
  const firstDecision = Math.max(strategy.lookback - 1, startIdx - 1);

  let cash = config.initialCapital;
  let position: OpenPosition | null = null;
  let pending: Signal = 'hold';
  let barsInMarket = 0;

  const closePosition = (pos: OpenPosition, time: number, marketPrice: number, forcedExit: boolean) => {
    const price = marketPrice * (1 - config.slippageRate);
    const gross = pos.quantity * price;
    const exitFee = gross * config.feeRate;
    const proceeds = gross - exitFee;
    cash += proceeds;
    trades.push({
      entryTime: pos.entryTime,
      entryPrice: pos.entryPrice,
      exitTime: time,
      exitPrice: price,
      quantity: pos.quantity,
      cost: pos.cost,
      proceeds,
      pnl: proceeds - pos.cost,
      returnPct: proceeds / pos.cost - 1,
      fees: pos.entryFee + exitFee,
      forcedExit,
    });
  };

  for (let i = Math.max(firstDecision, 0); i < n; i++) {
    const candle = candles[i] as Candle;

    // 1. Ejecutar la orden decidida en la vela anterior, al precio de apertura.
    if (pending === 'buy' && position === null) {
      const price = candle.open * (1 + config.slippageRate);
      const notional = cash * config.positionFraction;
      const entryFee = notional * config.feeRate;
      position = {
        entryTime: candle.openTime,
        entryPrice: price,
        quantity: (notional - entryFee) / price,
        cost: notional,
        entryFee,
      };
      cash -= notional;
    } else if (pending === 'sell' && position !== null) {
      closePosition(position, candle.openTime, candle.open, false);
      position = null;
    }
    pending = 'hold';

    // 2. Valorar la cartera al cierre.
    if (i >= startIdx) {
      if (position) barsInMarket++;
      equity.push({ time: candle.openTime, equity: cash + (position ? position.quantity * candle.close : 0) });
    }

    // 3. Decidir para la vela siguiente (no tiene sentido en la última).
    if (i >= firstDecision && i < n - 1) {
      const window = candles.slice(i - strategy.lookback + 1, i + 1);
      const signal = strategy.decide(window, { inPosition: position !== null });
      if ((signal === 'buy' && !position) || (signal === 'sell' && position)) pending = signal;
    }
  }

  if (position) {
    const last = candles[n - 1] as Candle;
    closePosition(position, last.openTime, last.close, true);
    // La valoración final refleja los costes de cerrar.
    const lastPoint = equity[equity.length - 1];
    if (lastPoint) lastPoint.equity = cash;
  }

  return { config, trades, equity, barsInMarket };
}

function validateConfig(c: BacktestConfig): void {
  if (!(c.initialCapital > 0)) throw new Error('initialCapital debe ser > 0');
  if (c.feeRate < 0 || c.feeRate >= 0.1) throw new Error('feeRate fuera de rango (0 a 0.1)');
  if (c.slippageRate < 0 || c.slippageRate >= 0.1) throw new Error('slippageRate fuera de rango (0 a 0.1)');
  if (!(c.positionFraction > 0 && c.positionFraction <= 1)) throw new Error('positionFraction debe estar entre 0 y 1');
}
