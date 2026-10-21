import { parseTimeframe } from './timeframe';
import type { Candle } from './types';

const DAY_MS = 86_400_000;

/**
 * Agrupa velas en una temporalidad mayor (p. ej. 1h → 4h o 1d), alineadas en UTC.
 *
 * - open = apertura de la primera, close = cierre de la última,
 *   high/low = extremos del grupo, volume = suma.
 * - Solo devuelve grupos completos en sus extremos: si los datos empiezan a mitad de un día
 *   o el último día aún no ha terminado, esos grupos se descartan. Un día a medias no es una
 *   vela diaria y contaminaría las decisiones.
 */
export function resample(candles: readonly Candle[], targetTimeframe: string): Candle[] {
  if (candles.length === 0) return [];
  const first = candles[0] as Candle;
  const sourceMs = parseTimeframe(first.timeframe);
  const targetMs = parseTimeframe(targetTimeframe);

  if (targetMs === sourceMs) return candles.map((c) => ({ ...c }));
  if (targetMs < sourceMs || targetMs % sourceMs !== 0) {
    throw new Error(`No se puede agrupar ${first.timeframe} en ${targetTimeframe}: debe ser un múltiplo mayor`);
  }
  if (targetMs > DAY_MS || DAY_MS % targetMs !== 0) {
    // Las semanas y los meses no se alinean con el epoch en UTC; no se soportan.
    throw new Error(`Temporalidad de agrupación no soportada: ${targetTimeframe} (usa 2h, 4h, 6h, 8h, 12h o 1d)`);
  }

  const bucketOf = (t: number) => Math.floor(t / targetMs) * targetMs;
  const firstBucket = bucketOf(first.openTime);
  const skipBefore = first.openTime === firstBucket ? firstBucket : firstBucket + targetMs;
  const lastSourceEnd = (candles[candles.length - 1] as Candle).openTime + sourceMs;

  const out: Candle[] = [];
  let current: Candle | null = null;
  for (const c of candles) {
    if (c.openTime < skipBefore) continue;
    const bucket = bucketOf(c.openTime);
    if (current && current.openTime === bucket) {
      current.high = Math.max(current.high, c.high);
      current.low = Math.min(current.low, c.low);
      current.close = c.close;
      current.volume += c.volume;
    } else {
      if (current) out.push(current);
      current = { ...c, timeframe: targetTimeframe, openTime: bucket };
    }
  }
  if (current && current.openTime + targetMs <= lastSourceEnd) out.push(current);
  return out;
}
