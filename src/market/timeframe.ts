const UNIT_MS: Record<string, number> = {
  m: 60_000,
  h: 3_600_000,
  d: 86_400_000,
  w: 604_800_000,
};

/** Convierte una temporalidad estilo ccxt ("15m", "1h", "1d") a milisegundos. */
export function parseTimeframe(timeframe: string): number {
  const match = /^(\d+)([mhdw])$/.exec(timeframe);
  if (!match) {
    throw new Error(`Temporalidad no soportada: "${timeframe}"`);
  }
  const amount = Number(match[1]);
  const unit = UNIT_MS[match[2] as string] as number;
  if (amount <= 0) {
    throw new Error(`Temporalidad no soportada: "${timeframe}"`);
  }
  return amount * unit;
}

/** Una vela está cerrada cuando su periodo completo ya pasó. */
export function isClosed(openTime: number, timeframeMs: number, now: number): boolean {
  return openTime + timeframeMs <= now;
}
