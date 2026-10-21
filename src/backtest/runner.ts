import type { Candle } from '../market/types';
import { runBacktest } from './engine';
import { computeMetrics, type Metrics } from './metrics';
import type { Period } from './periods';
import { BuyAndHold } from './strategies/buy-and-hold';
import type { BacktestConfig, BacktestResult, Strategy } from './types';

export interface ComparisonResult {
  strategy: { result: BacktestResult; metrics: Metrics };
  benchmark: { result: BacktestResult; metrics: Metrics };
  /**
   * Inicio real de la comparación. Puede ser posterior al del periodo si no había historia
   * suficiente para calentar los indicadores de la estrategia.
   */
  effectiveFrom: number;
}

/**
 * Ejecuta la estrategia y la referencia (comprar y aguantar) sobre exactamente el mismo
 * periodo y con los mismos costes. `candles` debe incluir el calentamiento previo al periodo.
 *
 * Ambas empiezan cuando la estrategia puede operar por primera vez: si la referencia empezara
 * antes, se compararían periodos distintos.
 */
export function compareWithBenchmark(
  candles: readonly Candle[],
  strategy: Strategy,
  config: BacktestConfig,
  period: Period,
  timeframeMs: number,
): ComparisonResult {
  const inPeriod = candles.filter((c) => c.openTime < period.to);
  // La primera decisión es al cierre de la vela lookback-1; la primera ejecución, en la siguiente.
  const firstTradable = inPeriod[strategy.lookback]?.openTime ?? Number.POSITIVE_INFINITY;
  const effectiveFrom = Math.max(period.from, firstTradable);

  const result = runBacktest(inPeriod, strategy, config, effectiveFrom);
  const benchResult = runBacktest(inPeriod, new BuyAndHold(), config, effectiveFrom);
  return {
    strategy: { result, metrics: computeMetrics(result, timeframeMs) },
    benchmark: { result: benchResult, metrics: computeMetrics(benchResult, timeframeMs) },
    effectiveFrom,
  };
}

/** Conclusiones honestas para mostrar debajo de la tabla. */
export function verdict(s: Metrics, b: Metrics): string[] {
  const lines: string[] = [];
  if (s.trades === 0) {
    return ['La estrategia no hizo ninguna operación en este periodo.'];
  }
  if (s.trades < 30) {
    lines.push(`Solo ${s.trades} operaciones: muestra pequeña, el resultado puede deberse a la suerte.`);
  }
  const betterReturn = s.totalReturn > b.totalReturn;
  const betterSharpe = s.sharpe > b.sharpe;
  const lowerDrawdown = s.maxDrawdown < b.maxDrawdown;

  if (betterReturn && betterSharpe) {
    lines.push('Supera a comprar y aguantar en rendimiento y en rendimiento ajustado al riesgo.');
  } else if (betterReturn) {
    lines.push('Gana más que comprar y aguantar, pero asumiendo más riesgo por unidad de rendimiento (Sharpe menor).');
  } else if (betterSharpe && lowerDrawdown) {
    lines.push('Gana menos que comprar y aguantar, pero con caídas menores y mejor Sharpe. Puede tener sentido si se prioriza el riesgo.');
  } else if (lowerDrawdown) {
    const pts = ((b.maxDrawdown - s.maxDrawdown) * 100).toFixed(1);
    lines.push(
      `NO supera a comprar y aguantar en rendimiento ni en Sharpe, aunque su peor caída es ${pts} puntos menor.`,
    );
  } else {
    lines.push('NO supera a comprar y aguantar: ni en rendimiento ni en rendimiento ajustado al riesgo.');
  }
  if (s.profitFactor < 1) {
    lines.push('Profit factor < 1: sus operaciones pierden más de lo que ganan una vez descontados los costes.');
  }
  return lines;
}
