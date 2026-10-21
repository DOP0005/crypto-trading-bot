import type { Candle } from '../market/types';

export type Signal = 'buy' | 'sell' | 'hold';

export interface StrategyContext {
  /** true si hay una posición abierta. */
  inPosition: boolean;
  /** Fracción del patrimonio invertida al cierre de la vela actual (0 a 1). */
  weight: number;
}

/**
 * Una estrategia decide al cierre de cada vela. Solo recibe las últimas `lookback`
 * velas cerradas: es estructuralmente imposible que vea el futuro.
 *
 * Hay dos estilos; una estrategia implementa uno de los dos:
 * - `decide`: todo o nada (comprar con `positionFraction` del capital, o vender todo).
 * - `targetWeight`: exposición gradual. Devuelve qué fracción del patrimonio debe estar
 *   invertida (0 a 1), o null para no tocar nada.
 */
export interface Strategy {
  readonly name: string;
  readonly params: Record<string, number>;
  /** Cuántas velas cerradas necesita para decidir (incluida la actual). */
  readonly lookback: number;
  decide?(window: readonly Candle[], ctx: StrategyContext): Signal;
  targetWeight?(window: readonly Candle[], ctx: StrategyContext): number | null;
}

export interface BacktestConfig {
  initialCapital: number;
  /** Comisión por operación sobre el nominal (0.001 = 0,1 %). */
  feeRate: number;
  /** Deslizamiento: la compra se ejecuta este % por encima de la apertura y la venta por debajo. */
  slippageRate: number;
  /** Fracción del capital que se invierte en cada compra en modo todo o nada (1 = todo). */
  positionFraction: number;
}

/** Operación de ida y vuelta (solo en modo todo o nada). */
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

/** Cada orden ejecutada, en cualquier modo: compra, venta o reajuste parcial. */
export interface Fill {
  time: number;
  side: 'buy' | 'sell';
  quantity: number;
  /** Precio de ejecución, deslizamiento incluido. */
  price: number;
  /** Nominal de la orden al precio de ejecución. */
  value: number;
  fee: number;
}

export interface EquityPoint {
  time: number;
  equity: number;
  /** Fracción del patrimonio invertida al cierre. */
  weight: number;
}

export interface BacktestResult {
  config: BacktestConfig;
  mode: 'binary' | 'weighted';
  /** Operaciones de ida y vuelta. Vacío en modo gradual, donde no tienen sentido. */
  trades: Trade[];
  fills: Fill[];
  equity: EquityPoint[];
}
