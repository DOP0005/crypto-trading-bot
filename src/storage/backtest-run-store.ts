import type { DataSource, Repository } from 'typeorm';
import { BacktestRunEntity } from './backtest-run.entity';

export type NewBacktestRun = Omit<BacktestRunEntity, 'id' | 'createdAt'>;

export class BacktestRunStore {
  private readonly repo: Repository<BacktestRunEntity>;

  constructor(dataSource: DataSource) {
    this.repo = dataSource.getRepository(BacktestRunEntity);
  }

  async save(run: NewBacktestRun): Promise<BacktestRunEntity> {
    return this.repo.save(this.repo.create(run));
  }

  /** Cuántas veces se ha mirado el periodo de examen con esta misma estrategia y parámetros. */
  async countTestRuns(run: Pick<NewBacktestRun, 'exchange' | 'symbol' | 'timeframe' | 'strategy' | 'params'>): Promise<number> {
    return this.repo
      .createQueryBuilder('r')
      .where('r.touches_test = true')
      .andWhere('r.exchange = :exchange AND r.symbol = :symbol AND r.timeframe = :timeframe AND r.strategy = :strategy', run)
      .andWhere('r.params = CAST(:params AS jsonb)', { params: JSON.stringify(run.params) })
      .getCount();
  }

  async recent(limit: number): Promise<BacktestRunEntity[]> {
    return this.repo.find({ order: { id: 'DESC' }, take: limit });
  }
}
