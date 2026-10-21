import type { Candle } from '../../market/types';
import type { Signal, Strategy, StrategyContext } from '../types';

/**
 * Filtro de tendencia: mantener el activo mientras el precio esté por encima de su media
 * de `period` velas y pasar a liquidez cuando caiga por debajo.
 *
 * La banda evita entrar y salir con cada roce de la media: para comprar, el cierre tiene que
 * superar la media en un `band` %; para vender, quedar un `band` % por debajo.
 *
 * Objetivo: no ganar más que comprar y aguantar, sino esquivar la mayor parte de los desplomes.
 */
export class TrendFilter implements Strategy {
  readonly name = 'trend-filter';
  readonly params: { period: number; band: number };
  readonly lookback: number;

  constructor(params: Record<string, number> = {}) {
    const unknown = Object.keys(params).filter((k) => k !== 'period' && k !== 'band');
    if (unknown.length) throw new Error(`trend-filter no reconoce: ${unknown.join(', ')} (usa period y band)`);
    const period = params.period ?? 200;
    const band = params.band ?? 0.01;
    if (!Number.isInteger(period) || period < 2) throw new Error('trend-filter: period debe ser un entero >= 2');
    if (!(band >= 0 && band < 0.5)) throw new Error('trend-filter: band debe estar entre 0 y 0.5 (0.01 = 1 %)');
    this.params = { period, band };
    this.lookback = period;
  }

  decide(window: readonly Candle[], ctx: StrategyContext): Signal {
    let sum = 0;
    for (const c of window) sum += c.close;
    const sma = sum / window.length;
    const close = (window[window.length - 1] as Candle).close;

    if (!ctx.inPosition && close > sma * (1 + this.params.band)) return 'buy';
    if (ctx.inPosition && close < sma * (1 - this.params.band)) return 'sell';
    return 'hold';
  }
}
