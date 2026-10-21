import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { BacktestRunEntity } from './backtest-run.entity';
import { CandleEntity } from './candle.entity';
import { CreateCandles1761080000000 } from './migrations/1761080000000-CreateCandles';
import { CreateBacktestRuns1761090000000 } from './migrations/1761090000000-CreateBacktestRuns';

export function createDataSource(url: string, ssl: boolean): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    entities: [CandleEntity, BacktestRunEntity],
    migrations: [CreateCandles1761080000000, CreateBacktestRuns1761090000000],
    synchronize: false,
    logging: false,
  });
}
