import { Column, CreateDateColumn, Entity, PrimaryGeneratedColumn } from 'typeorm';

/** Registro permanente de cada backtest ejecutado: es el diario de decisiones del proyecto. */
@Entity({ name: 'backtest_runs' })
export class BacktestRunEntity {
  @PrimaryGeneratedColumn()
  id: number;

  @CreateDateColumn({ name: 'created_at', type: 'timestamptz' })
  createdAt: Date;

  @Column({ type: 'varchar', length: 32 })
  exchange: string;

  @Column({ type: 'varchar', length: 32 })
  symbol: string;

  @Column({ type: 'varchar', length: 8 })
  timeframe: string;

  @Column({ type: 'varchar', length: 64 })
  strategy: string;

  @Column({ type: 'jsonb' })
  params: Record<string, number>;

  @Column({ type: 'varchar', length: 16 })
  period: string;

  @Column({ name: 'range_from', type: 'timestamptz' })
  rangeFrom: Date;

  @Column({ name: 'range_to', type: 'timestamptz' })
  rangeTo: Date;

  @Column({ name: 'touches_test', type: 'boolean' })
  touchesTest: boolean;

  @Column({ type: 'jsonb' })
  config: Record<string, number>;

  @Column({ type: 'jsonb' })
  metrics: Record<string, number | null>;

  @Column({ type: 'jsonb' })
  benchmark: Record<string, number | null>;
}
