import type { Command } from 'commander';
import { DEFAULT_CONFIG } from '../backtest/engine';
import type { Metrics } from '../backtest/metrics';
import { resolvePeriod, TEST_START, touchesTest } from '../backtest/periods';
import { compareWithBenchmark, verdict } from '../backtest/runner';
import { createStrategy, parseParams, STRATEGIES } from '../backtest/strategies';
import type { BacktestConfig } from '../backtest/types';
import { loadConfig } from '../config';
import { logger } from '../logger';
import { resample } from '../market/resample';
import { parseTimeframe } from '../market/timeframe';
import { BacktestRunStore } from '../storage/backtest-run-store';
import { TypeOrmCandleStore } from '../storage/candle-store';
import { withDb } from '../storage/with-db';

const pct = (x: number) => (Number.isNaN(x) ? '—' : `${(x * 100).toFixed(2)} %`);
const num = (x: number, d = 2) => (Number.isNaN(x) ? '—' : Number.isFinite(x) ? x.toFixed(d) : '∞');
const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);

function metricRows(s: Metrics, b: Metrics, weighted: boolean) {
  const row = (métrica: string, f: (m: Metrics) => string) => ({ métrica, estrategia: f(s), 'comprar y aguantar': f(b) });
  return [
    row('Capital final', (m) => num(m.finalEquity)),
    row('Rendimiento total', (m) => pct(m.totalReturn)),
    row('Rendimiento anual (CAGR)', (m) => pct(m.cagr)),
    row('Peor caída (drawdown)', (m) => `-${pct(m.maxDrawdown)}`),
    row('Sharpe', (m) => num(m.sharpe)),
    row(weighted ? 'Órdenes (compras y reajustes)' : 'Operaciones', (m) => String(m.trades)),
    row('% operaciones ganadoras', (m) => pct(m.winRate)),
    row('Ganancia media', (m) => pct(m.avgWin)),
    row('Pérdida media', (m) => pct(m.avgLoss)),
    row('Profit factor', (m) => num(m.profitFactor)),
    row('Exposición media', (m) => pct(m.exposure)),
    row('Comisiones pagadas*', (m) => num(m.feesPaid)),
  ];
}

/** JSON no admite Infinity: se guarda como null. */
const toJson = (m: Metrics) =>
  Object.fromEntries(Object.entries(m).map(([k, v]) => [k, Number.isFinite(v) ? v : null])) as Record<string, number | null>;

interface BacktestOptions {
  strategy: string;
  params?: string;
  symbol?: string;
  period: string;
  from?: string;
  to?: string;
  capital: number;
  fee: number;
  slippage: number;
  fraction: number;
  resample?: string;
  confirmTest?: boolean;
  save: boolean;
}

export function registerBacktestCommands(program: Command): void {
  program
    .command('backtest')
    .description('Simula una estrategia sobre datos históricos y la compara con comprar y aguantar')
    .option('-s, --strategy <nombre>', `estrategia (${Object.keys(STRATEGIES).join(', ')})`, 'sma-cross')
    .option('-p, --params <lista>', 'parámetros, p. ej. "fast=20,slow=50"')
    .option('--symbol <par>', 'par a simular (por defecto, el primero de SYMBOLS)')
    .option('--period <nombre>', `train (2021–2024), test (desde ${day(TEST_START)}) o all`, 'train')
    .option('--from <fecha>', 'inicio personalizado AAAA-MM-DD (sustituye a --period)')
    .option('--to <fecha>', 'fin personalizado AAAA-MM-DD, exclusivo')
    .option('--capital <n>', 'capital inicial simulado', parseFloat, DEFAULT_CONFIG.initialCapital)
    .option('--fee <tasa>', 'comisión por operación (0.001 = 0,1 %)', parseFloat, DEFAULT_CONFIG.feeRate)
    .option('--slippage <tasa>', 'deslizamiento por operación (0.0005 = 0,05 %)', parseFloat, DEFAULT_CONFIG.slippageRate)
    .option('--fraction <n>', 'fracción del capital por compra (0–1)', parseFloat, DEFAULT_CONFIG.positionFraction)
    .option('--resample <tf>', 'agrupa las velas guardadas en una temporalidad mayor: 4h, 12h, 1d...')
    .option('--confirm-test', 'confirma que quieres usar el periodo de examen (2025+)')
    .option('--no-save', 'no guardar la ejecución en el registro (solo para periodos de diseño)')
    .action(async (opts: BacktestOptions) => {
      const config = loadConfig();
      // Temporalidad efectiva: la guardada, o la agrupada si se pide --resample.
      const timeframe = opts.resample ?? config.TIMEFRAME;
      const tfMs = parseTimeframe(timeframe);
      const symbol = opts.symbol ?? (config.SYMBOLS[0] as string);
      const strategy = createStrategy(opts.strategy, parseParams(opts.params));
      const period = resolvePeriod(opts.period, opts.from, opts.to);
      const btConfig: BacktestConfig = {
        initialCapital: opts.capital,
        feeRate: opts.fee,
        slippageRate: opts.slippage,
        positionFraction: opts.fraction,
      };
      const testRun = touchesTest(period);

      if (testRun && !opts.confirmTest) {
        throw new Error(
          `Este periodo incluye datos de examen (desde ${day(TEST_START)}). ` +
            'Úsalo solo cuando la estrategia y sus parámetros estén decididos con datos de train. ' +
            'Si es el momento, repite el comando con --confirm-test.',
        );
      }

      await withDb(config, async (ds) => {
        const runs = new BacktestRunStore(ds);
        const key = { exchange: config.EXCHANGE, symbol, timeframe: config.TIMEFRAME };
        const runKey = { ...key, timeframe };

        if (testRun) {
          const previous = await runs.countTestRuns({ ...runKey, strategy: strategy.name, params: strategy.params });
          if (previous > 0) {
            logger.warn(
              `Ya miraste el examen ${previous} ${previous === 1 ? 'vez' : 'veces'} con esta misma configuración. ` +
                'Si después ajustaste algo, este resultado ya no es una prueba independiente.',
            );
          }
        }

        const warmupFrom = period.from - strategy.lookback * tfMs;
        const stored = await new TypeOrmCandleStore(ds).range(key, warmupFrom, period.to);
        const candles = opts.resample ? resample(stored, opts.resample) : stored;
        const firstInPeriod = candles.findIndex((c) => c.openTime >= period.from);
        if (firstInPeriod === -1) {
          throw new Error(`No hay velas de ${symbol} ${timeframe} en el periodo. Ejecuta "npm run sync".`);
        }

        const { strategy: s, benchmark: b, effectiveFrom } = compareWithBenchmark(candles, strategy, btConfig, period, tfMs);
        if (!Number.isFinite(effectiveFrom)) {
          throw new Error(`No hay suficientes velas para calentar la estrategia (necesita ${strategy.lookback} velas de ${timeframe}).`);
        }
        const first = effectiveFrom;
        if (effectiveFrom > candles[firstInPeriod]!.openTime) {
          logger.warn(
            `No hay historia suficiente para calentar ${strategy.lookback} velas antes del periodo: ` +
              `la comparación empieza el ${day(effectiveFrom)}, y comprar y aguantar también.`,
          );
        }
        const last = candles[candles.length - 1]!.openTime;

        console.log(
          `\n${strategy.name} ${JSON.stringify(strategy.params)} · ${symbol} ${timeframe}${opts.resample ? ` (agrupadas desde ${config.TIMEFRAME})` : ''} · ${config.EXCHANGE}` +
            `\nPeriodo ${period.name}: ${day(first)} → ${day(last)} (${num(s.metrics.years, 1)} años)` +
            `\nCapital ${btConfig.initialCapital} · comisión ${pct(btConfig.feeRate)} · deslizamiento ${pct(btConfig.slippageRate)} · ${strategy.targetWeight ? 'exposición gradual' : `${pct(btConfig.positionFraction)} por compra`}\n`,
        );
        console.table(metricRows(s.metrics, b.metrics, s.result.mode === 'weighted'));
        console.log('* El deslizamiento no aparece aquí: ya está descontado en los precios de ejecución.\n');
        for (const line of verdict(s.metrics, b.metrics)) console.log(`→ ${line}`);

        if (opts.save || testRun) {
          if (!opts.save) logger.warn('Las ejecuciones sobre el examen siempre se registran: se ignora --no-save.');
          const saved = await runs.save({
            ...runKey,
            strategy: strategy.name,
            params: strategy.params,
            period: period.name,
            rangeFrom: new Date(effectiveFrom),
            rangeTo: new Date(Math.min(period.to, last + tfMs)),
            touchesTest: testRun,
            config: { ...btConfig },
            metrics: toJson(s.metrics),
            benchmark: toJson(b.metrics),
          });
          console.log(`\nRegistrada como ejecución #${saved.id}. Historial: npm run runs`);
        }
      });
    });

  program
    .command('runs')
    .description('Historial de backtests ejecutados')
    .option('-n, --limit <n>', 'cuántas mostrar', (v) => parseInt(v, 10), 20)
    .action(async (opts: { limit: number }) => {
      const config = loadConfig();
      await withDb(config, async (ds) => {
        const rows = await new BacktestRunStore(ds).recent(opts.limit);
        if (rows.length === 0) {
          logger.info('Todavía no hay backtests registrados. Prueba: npm run backtest');
          return;
        }
        const p = (v: number | null | undefined) => (v === null || v === undefined ? '—' : pct(v));
        console.table(
          rows.map((r) => ({
            '#': r.id,
            fecha: r.createdAt.toISOString().slice(0, 16).replace('T', ' '),
            estrategia: `${r.strategy} ${Object.entries(r.params).map(([k, v]) => `${k}=${v}`).join(',')}`,
            par: r.symbol,
            periodo: r.touchesTest ? `${r.period} ⚠ examen` : r.period,
            rendimiento: p(r.metrics.totalReturn),
            'vs comprar y aguantar': p(r.benchmark.totalReturn),
            'peor caída': r.metrics.maxDrawdown === null ? '—' : `-${p(r.metrics.maxDrawdown)}`,
            sharpe: r.metrics.sharpe === null ? '—' : num(r.metrics.sharpe as number),
            ops: r.metrics.trades,
          })),
        );
      });
    });
}
