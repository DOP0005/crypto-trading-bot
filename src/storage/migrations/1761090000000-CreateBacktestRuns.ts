import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateBacktestRuns1761090000000 implements MigrationInterface {
  name = 'CreateBacktestRuns1761090000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "backtest_runs" (
        "id"           serial        PRIMARY KEY,
        "created_at"   timestamptz   NOT NULL DEFAULT now(),
        "exchange"     varchar(32)   NOT NULL,
        "symbol"       varchar(32)   NOT NULL,
        "timeframe"    varchar(8)    NOT NULL,
        "strategy"     varchar(64)   NOT NULL,
        "params"       jsonb         NOT NULL,
        "period"       varchar(16)   NOT NULL,
        "range_from"   timestamptz   NOT NULL,
        "range_to"     timestamptz   NOT NULL,
        "touches_test" boolean       NOT NULL,
        "config"       jsonb         NOT NULL,
        "metrics"      jsonb         NOT NULL,
        "benchmark"    jsonb         NOT NULL
      )
    `);
    await queryRunner.query(
      `CREATE INDEX "IDX_backtest_runs_lookup" ON "backtest_runs" ("strategy", "symbol", "touches_test")`,
    );
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "backtest_runs"`);
  }
}
