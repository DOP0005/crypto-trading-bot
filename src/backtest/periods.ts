/**
 * Separación entre datos de diseño y datos de examen.
 *
 * - train: 2021–2024. Aquí se prueban ideas y se ajustan parámetros todas las veces que haga falta.
 * - test:  2025 en adelante. Es el examen final: se usa UNA vez por estrategia ya decidida.
 *          Cada vez que se mira y se reajusta algo, deja de ser un examen independiente.
 */
export const TEST_START = Date.UTC(2025, 0, 1);

export type PeriodName = 'train' | 'test' | 'all' | 'custom';

export interface Period {
  name: PeriodName;
  from: number;
  /** Exclusivo. */
  to: number;
}

export function resolvePeriod(name: string, from?: string, to?: string, now: number = Date.now()): Period {
  if (from || to) {
    const f = from ? Date.parse(from) : Date.UTC(2021, 0, 1);
    const t = to ? Date.parse(to) : now;
    if (Number.isNaN(f) || Number.isNaN(t)) throw new Error('Fechas --from/--to inválidas (usa AAAA-MM-DD)');
    if (f >= t) throw new Error('--from debe ser anterior a --to');
    return { name: 'custom', from: f, to: t };
  }
  switch (name) {
    case 'train':
      return { name, from: Date.UTC(2021, 0, 1), to: TEST_START };
    case 'test':
      return { name, from: TEST_START, to: now };
    case 'all':
      return { name, from: Date.UTC(2021, 0, 1), to: now };
    default:
      throw new Error(`Periodo desconocido: "${name}" (usa train, test o all)`);
  }
}

/** ¿El periodo incluye datos del examen? */
export function touchesTest(period: Period): boolean {
  return period.to > TEST_START;
}
