import type { Candle } from '../../market/types';
import type { Signal, Strategy, StrategyContext } from '../types';

function sma(candles: readonly Candle[], period: number, endExclusive: number): number {
  let sum = 0;
  for (let i = endExclusive - period; i < endExclusive; i++) sum += (candles[i] as Candle).close;
  return sum / period;
}

/**
 * Cruce de medias móviles simples: compra cuando la rápida cruza por encima de la lenta
 * y vende cuando cruza por debajo. Estrategia didáctica para validar el motor.
 */
export class SmaCross implements Strategy {
  readonly name = 'sma-cross';
  readonly params: { fast: number; slow: number };
  readonly lookback: number;

  constructor(params: Record<string, number> = {}) {
    // Un parámetro mal escrito ("fats=10") no debe ignorarse en silencio.
    const unknown = Object.keys(params).filter((k) => k !== 'fast' && k !== 'slow');
    if (unknown.length) throw new Error(`sma-cross no reconoce: ${unknown.join(', ')} (usa fast y slow)`);
    const fast = params.fast ?? 20;
    const slow = params.slow ?? 50;
    if (!Number.isInteger(fast) || !Number.isInteger(slow) || fast < 1 || slow <= fast) {
      throw new Error('sma-cross necesita enteros con 1 <= fast < slow');
    }
    this.params = { fast, slow };
    // +1 para comparar con la vela anterior y detectar el cruce.
    this.lookback = slow + 1;
  }

  decide(window: readonly Candle[], ctx: StrategyContext): Signal {
    const n = window.length;
    const { fast, slow } = this.params;
    const fastNow = sma(window, fast, n);
    const slowNow = sma(window, slow, n);
    const fastPrev = sma(window, fast, n - 1);
    const slowPrev = sma(window, slow, n - 1);

    if (!ctx.inPosition && fastPrev <= slowPrev && fastNow > slowNow) return 'buy';
    if (ctx.inPosition && fastPrev >= slowPrev && fastNow < slowNow) return 'sell';
    return 'hold';
  }
}
