import 'reflect-metadata';
import { DataSource } from 'typeorm';
import { CandleEntity } from './candle.entity';
import { CreateCandles1761080000000 } from './migrations/1761080000000-CreateCandles';

export function createDataSource(url: string, ssl: boolean): DataSource {
  return new DataSource({
    type: 'postgres',
    url,
    ssl: ssl ? { rejectUnauthorized: true } : false,
    entities: [CandleEntity],
    migrations: [CreateCandles1761080000000],
    synchronize: false,
    logging: false,
  });
}
