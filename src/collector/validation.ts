import type { Candle } from '../market/types';

const DAY_MS = 86_400_000;

/** Devuelve el motivo por el que una vela no es válida, o null si está bien. */
export function validateCandle(c: Candle, timeframeMs: number): string | null {
  const values = [c.open, c.high, c.low, c.close, c.volume];
  if (!values.every(Number.isFinite)) return 'valores no numéricos';
  if (c.low <= 0) return 'precio mínimo <= 0';
  if (c.high < c.low) return 'máximo menor que mínimo';
  if (c.open < c.low || c.open > c.high) return 'apertura fuera del rango';
  if (c.close < c.low || c.close > c.high) return 'cierre fuera del rango';
  if (c.volume < 0) return 'volumen negativo';
  // Las velas de hasta 1 día empiezan en múltiplos exactos de su duración (UTC).
  // Las semanales no: muchos exchanges las abren el lunes y el epoch fue un jueves.
  if (timeframeMs <= DAY_MS && c.openTime % timeframeMs !== 0) return 'apertura desalineada';
  return null;
}

export interface Gap {
  /** Primera vela que falta (ms UTC). */
  from: number;
  /** Última vela que falta (ms UTC). */
  to: number;
  missing: number;
}

/** Encuentra huecos en una serie ordenada de aperturas de velas. */
export function findGaps(openTimes: number[], timeframeMs: number): Gap[] {
  const gaps: Gap[] = [];
  for (let i = 1; i < openTimes.length; i++) {
    const prev = openTimes[i - 1] as number;
    const curr = openTimes[i] as number;
    const missing = Math.round((curr - prev) / timeframeMs) - 1;
    if (missing > 0) {
      gaps.push({ from: prev + timeframeMs, to: curr - timeframeMs, missing });
    }
  }
  return gaps;
}
