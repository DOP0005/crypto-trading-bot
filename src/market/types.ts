/** Vela (OHLCV): resumen del precio en un periodo. Los tiempos van en milisegundos UTC. */
export interface Candle {
  exchange: string;
  symbol: string;
  timeframe: string;
  openTime: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/** Fuente de datos de mercado. Solo lectura: nunca opera ni necesita credenciales. */
export interface MarketDataSource {
  readonly exchangeId: string;
  /** Devuelve velas ordenadas por openTime ascendente, empezando en `since`. */
  fetchCandles(symbol: string, timeframe: string, since: number, limit: number): Promise<Candle[]>;
}
