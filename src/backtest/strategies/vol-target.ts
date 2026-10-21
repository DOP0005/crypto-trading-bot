import type { Candle } from '../../market/types';
import type { Strategy, StrategyContext } from '../types';

const YEAR_MS = 365.25 * 86_400_000;

/** Volatilidad anualizada de los rendimientos logarítmicos de cierre a cierre. */
export function realizedVolatility(window: readonly Candle[]): number {
  const returns: number[] = [];
  for (let i = 1; i < window.length; i++) {
    returns.push(Math.log((window[i] as Candle).close / (window[i - 1] as Candle).close));
  }
  if (returns.length < 2) return 0;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);
  // La temporalidad se deduce de las propias velas: sirve igual para 1h, 4h o 1d.
  const barMs = (window[1] as Candle).openTime - (window[0] as Candle).openTime;
  return Math.sqrt(variance) * Math.sqrt(YEAR_MS / barMs);
}

/**
 * Exposición según la volatilidad: invierte target / volatilidad reciente, con un máximo del 100 %.
 * Con volatilidad baja, todo dentro; cuando el mercado se agita, reduce la posición de forma gradual.
 *
 * Para no pagar comisiones por cambios pequeños, solo reajusta cuando el peso deseado se aleja
 * del actual al menos `threshold` (0.1 = 10 puntos).
 */
export class VolTarget implements Strategy {
  readonly name = 'vol-target';
  readonly params: { vol: number; target: number; threshold: number };
  readonly lookback: number;

  constructor(params: Record<string, number> = {}) {
    const known = ['vol', 'target', 'threshold'];
    const unknown = Object.keys(params).filter((k) => !known.includes(k));
    if (unknown.length) throw new Error(`vol-target no reconoce: ${unknown.join(', ')} (usa ${known.join(', ')})`);
    const vol = params.vol ?? 30;
    const target = params.target ?? 0.5;
    const threshold = params.threshold ?? 0.1;
    if (!Number.isInteger(vol) || vol < 5) throw new Error('vol-target: vol debe ser un entero >= 5 (velas para medir la volatilidad)');
    if (!(target > 0 && target <= 3)) throw new Error('vol-target: target es la volatilidad anual objetivo, entre 0 y 3 (0.5 = 50 %)');
    if (!(threshold >= 0 && threshold < 1)) throw new Error('vol-target: threshold debe estar entre 0 y 1');
    this.params = { vol, target, threshold };
    // vol rendimientos necesitan vol + 1 cierres.
    this.lookback = vol + 1;
  }

  /** Peso deseado sin aplicar el umbral de reajuste. */
  desiredWeight(window: readonly Candle[]): number {
    const realized = realizedVolatility(window);
    if (realized <= 0) return 1;
    return Math.min(1, this.params.target / realized);
  }

  targetWeight(window: readonly Candle[], ctx: StrategyContext): number | null {
    const desired = this.desiredWeight(window);
    return Math.abs(desired - ctx.weight) >= this.params.threshold ? desired : null;
  }
}
