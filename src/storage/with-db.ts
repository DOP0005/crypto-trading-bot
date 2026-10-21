import type { DataSource } from 'typeorm';
import type { AppConfig } from '../config';
import { createDataSource } from './data-source';

/** Abre la conexión, ejecuta `fn` y la cierra siempre, aunque falle. */
export async function withDb<T>(config: AppConfig, fn: (ds: DataSource) => Promise<T>): Promise<T> {
  const ds = createDataSource(config.DATABASE_URL, config.DATABASE_SSL);
  await ds.initialize();
  try {
    return await fn(ds);
  } finally {
    await ds.destroy();
  }
}
