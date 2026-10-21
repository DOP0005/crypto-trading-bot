import type { DataSource, Repository } from 'typeorm';
import type { Candle } from '../market/types';
import { CandleEntity } from './candle.entity';

export interface SeriesKey {
  exchange: string;
  symbol: string;
  timeframe: string;
}

export interface SeriesSummary {
  symbol: string;
  timeframe: string;
  count: number;
  first: number | null;
  last: number | null;
}

/** Persistencia de velas. La interfaz permite probar el recolector sin base de datos. */
export interface CandleStore {
  /** Inserta o actualiza velas. Devuelve cuántas se escribieron. */
  upsert(candles: Candle[]): Promise<number>;
  latestOpenTime(key: SeriesKey): Promise<number | null>;
  /** Velas con openTime en [from, to), ordenadas. */
  range(key: SeriesKey, from: number, to: number): Promise<Candle[]>;
  openTimes(key: SeriesKey): Promise<number[]>;
  summary(exchange: string): Promise<SeriesSummary[]>;
}

const CHUNK = 500;

export class TypeOrmCandleStore implements CandleStore {
  private readonly repo: Repository<CandleEntity>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(CandleEntity);
  }

  async upsert(candles: Candle[]): Promise<number> {
    for (let i = 0; i < candles.length; i += CHUNK) {
      const rows = candles.slice(i, i + CHUNK).map((c) => this.repo.create({ ...c, openTime: new Date(c.openTime) }));
      await this.repo.upsert(rows, ['exchange', 'symbol', 'timeframe', 'openTime']);
    }
    return candles.length;
  }

  async latestOpenTime(key: SeriesKey): Promise<number | null> {
    const row = await this.repo
      .createQueryBuilder('c')
      .select('MAX(c.open_time)', 'max')
      .where('c.exchange = :exchange AND c.symbol = :symbol AND c.timeframe = :timeframe', key)
      .getRawOne<{ max: Date | null }>();
    return row?.max ? new Date(row.max).getTime() : null;
  }

  async range(key: SeriesKey, from: number, to: number): Promise<Candle[]> {
    const rows = await this.repo
      .createQueryBuilder('c')
      .where('c.exchange = :exchange AND c.symbol = :symbol AND c.timeframe = :timeframe', key)
      .andWhere('c.open_time >= :from AND c.open_time < :to', { from: new Date(from), to: new Date(to) })
      .orderBy('c.open_time', 'ASC')
      .getMany();
    return rows.map((r) => ({
      exchange: r.exchange,
      symbol: r.symbol,
      timeframe: r.timeframe,
      openTime: r.openTime.getTime(),
      open: r.open,
      high: r.high,
      low: r.low,
      close: r.close,
      volume: r.volume,
    }));
  }

  async openTimes(key: SeriesKey): Promise<number[]> {
    const rows = await this.repo.find({
      select: { openTime: true },
      where: key,
      order: { openTime: 'ASC' },
    });
    return rows.map((r) => r.openTime.getTime());
  }

  async summary(exchange: string): Promise<SeriesSummary[]> {
    const rows = await this.repo
      .createQueryBuilder('c')
      .select('c.symbol', 'symbol')
      .addSelect('c.timeframe', 'timeframe')
      .addSelect('COUNT(*)', 'count')
      .addSelect('MIN(c.open_time)', 'first')
      .addSelect('MAX(c.open_time)', 'last')
      .where('c.exchange = :exchange', { exchange })
      .groupBy('c.symbol')
      .addGroupBy('c.timeframe')
      .orderBy('c.symbol')
      .getRawMany<{ symbol: string; timeframe: string; count: string; first: Date; last: Date }>();
    return rows.map((r) => ({
      symbol: r.symbol,
      timeframe: r.timeframe,
      count: Number(r.count),
      first: r.first ? new Date(r.first).getTime() : null,
      last: r.last ? new Date(r.last).getTime() : null,
    }));
  }
}
