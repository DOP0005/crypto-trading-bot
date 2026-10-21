import type { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateCandles1761080000000 implements MigrationInterface {
  name = 'CreateCandles1761080000000';

  async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "candles" (
        "exchange"  varchar(32)      NOT NULL,
        "symbol"    varchar(32)      NOT NULL,
        "timeframe" varchar(8)       NOT NULL,
        "open_time" timestamptz      NOT NULL,
        "open"      double precision NOT NULL,
        "high"      double precision NOT NULL,
        "low"       double precision NOT NULL,
        "close"     double precision NOT NULL,
        "volume"    double precision NOT NULL,
        CONSTRAINT "PK_candles" PRIMARY KEY ("exchange", "symbol", "timeframe", "open_time"),
        CONSTRAINT "CHK_candles_prices" CHECK (
          "low" > 0 AND "high" >= "low" AND "open" BETWEEN "low" AND "high"
          AND "close" BETWEEN "low" AND "high" AND "volume" >= 0
        )
      )
    `);
  }

  async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "candles"`);
  }
}
