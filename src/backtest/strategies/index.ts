import type { Strategy } from '../types';
import { BuyAndHold } from './buy-and-hold';
import { SmaCross } from './sma-cross';
import { TrendFilter } from './trend-filter';
import { VolTarget } from './vol-target';

/** Registro de estrategias disponibles desde la línea de comandos. */
export const STRATEGIES: Record<string, (params: Record<string, number>) => Strategy> = {
  'sma-cross': (p) => new SmaCross(p),
  'trend-filter': (p) => new TrendFilter(p),
  'vol-target': (p) => new VolTarget(p),
  'buy-and-hold': () => new BuyAndHold(),
};

export function createStrategy(name: string, params: Record<string, number>): Strategy {
  const factory = STRATEGIES[name];
  if (!factory) {
    throw new Error(`Estrategia desconocida: "${name}". Disponibles: ${Object.keys(STRATEGIES).join(', ')}`);
  }
  return factory(params);
}

/** "fast=20,slow=50" → { fast: 20, slow: 50 } */
export function parseParams(text: string | undefined): Record<string, number> {
  if (!text) return {};
  const params: Record<string, number> = {};
  for (const pair of text.split(',').map((s) => s.trim()).filter(Boolean)) {
    const [key, raw] = pair.split('=').map((s) => s.trim());
    const value = Number(raw);
    if (!key || raw === undefined || raw === '' || !Number.isFinite(value)) {
      throw new Error(`Parámetro inválido: "${pair}" (formato: nombre=número)`);
    }
    params[key] = value;
  }
  return params;
}
