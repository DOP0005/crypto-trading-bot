import { Column, Entity, PrimaryColumn } from 'typeorm';

/** Una fila por vela. La clave primaria natural evita duplicados al re-descargar. */
@Entity({ name: 'candles' })
export class CandleEntity {
  @PrimaryColumn({ type: 'varchar', length: 32 })
  exchange: string;

  @PrimaryColumn({ type: 'varchar', length: 32 })
  symbol: string;

  @PrimaryColumn({ type: 'varchar', length: 8 })
  timeframe: string;

  @PrimaryColumn({ name: 'open_time', type: 'timestamptz' })
  openTime: Date;

  @Column({ type: 'double precision' })
  open: number;

  @Column({ type: 'double precision' })
  high: number;

  @Column({ type: 'double precision' })
  low: number;

  @Column({ type: 'double precision' })
  close: number;

  @Column({ type: 'double precision' })
  volume: number;
}
