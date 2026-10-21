import type { Candle } from '../market/types';

export type Signal = 'buy' | 'sell' | 'hold';

export interface StrategyContext {
  /** true si hay una posición abierta (o una compra pendiente de ejecutar). */
  inPosition: boolean;
}

/**
 * Una estrategia decide al cierre de cada vela. Solo recibe las últimas `lookback`
 * velas cerradas: es estructuralmente imposible que vea el futuro.
 */
export interface Strategy {
  readonly name: string;
  readonly params: Record<string, number>;
  /** Cuántas velas cerradas necesita para decidir (incluida la actual). */
  readonly lookback: number;
  decide(window: readonly Candle[], ctx: StrategyContext): Signal;
}

export interface BacktestConfig {
  initialCapital: number;
  /** Comisión por operación sobre el nominal (0.001 = 0,1 %). */
  feeRate: number;
  /** Deslizamiento: la compra se ejecuta este % por encima de la apertura y la venta por debajo. */
  slippageRate: number;
  /** Fracción del capital que se invierte en cada compra (1 = todo). */
  positionFraction: number;
}

export interface Trade {
  entryTime: number;
  entryPrice: number;
  exitTime: number;
  exitPrice: number;
  quantity: number;
  /** Dinero invertido, comisión de entrada incluida. */
  cost: number;
  /** Dinero recibido al vender, comisión de salida descontada. */
  proceeds: number;
  pnl: number;
  /** Rendimiento de la operación sobre lo invertido. */
  returnPct: number;
  fees: number;
  /** Cerrada a la fuerza al final del periodo, no por señal de la estrategia. */
  forcedExit: boolean;
}

export interface EquityPoint {
  time: number;
  equity: number;
}

export interface BacktestResult {
  config: BacktestConfig;
  trades: Trade[];
  equity: EquityPoint[];
  /** Horas (velas) con posición abierta. */
  barsInMarket: number;
}
