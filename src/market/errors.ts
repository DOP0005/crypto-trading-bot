import * as ccxt from 'ccxt';

/** El exchange rechaza las peticiones por la ubicación de la IP. Reintentar no sirve. */
export class LocationBlockedError extends Error {
  constructor(
    readonly exchangeId: string,
    detail: string,
  ) {
    super(`${exchangeId} bloquea peticiones desde tu ubicación (${detail}). Ejecuta "npm run probe" para buscar otro exchange.`);
    this.name = 'LocationBlockedError';
  }
}

export type ErrorKind = 'blocked' | 'transient' | 'fatal';

const BLOCKED_PATTERNS = [
  /\b451\b/,
  /\b403\b.*(forbidden|restricted|country|region|location)/i,
  /restricted location/i,
  /not (available|supported) in your (country|region|location)/i,
  /unavailable for legal reasons/i,
  /cloudfront.*block/i,
];

/** Decide si un error es un bloqueo geográfico, un fallo pasajero de red o algo definitivo. */
export function classifyError(err: unknown): ErrorKind {
  const message = err instanceof Error ? err.message : String(err);
  if (BLOCKED_PATTERNS.some((p) => p.test(message))) return 'blocked';
  // ccxt modela 451/403 como ExchangeNotAvailable, que hereda de NetworkError:
  // por eso el bloqueo se comprueba antes que el error de red.
  if (err instanceof ccxt.NetworkError) return 'transient';
  return 'fatal';
}

/** Primera línea útil del mensaje, sin el JSON que añaden algunos exchanges. */
export function shortMessage(err: unknown): string {
  const message = err instanceof Error ? err.message : String(err);
  const firstLine = message.split('\n')[0] ?? message;
  return firstLine.replace(/\s*\{\s*$/, '').slice(0, 200);
}
