import { resample } from '../src/market/resample';
import { candle, HOUR, T0 } from './helpers';

const DAY = 24 * HOUR;

/** n velas horarias desde `start`, con precios crecientes 1, 2, 3... */
function hours(start: number, n: number) {
  return Array.from({ length: n }, (_, i) =>
    candle(start + i * HOUR, { open: i + 1, close: i + 1.5, high: i + 2, low: i + 0.5, volume: 1 }),
  );
}

describe('resample', () => {
  it('agrupa 48 velas horarias en 2 diarias con OHLCV correcto', () => {
    const days = resample(hours(T0, 48), '1d');
    expect(days).toHaveLength(2);
    expect(days[0]).toMatchObject({ openTime: T0, timeframe: '1d', open: 1, high: 25, low: 0.5, close: 24.5, volume: 24 });
    expect(days[1]).toMatchObject({ openTime: T0 + DAY, open: 25, high: 49, low: 24.5, close: 48.5, volume: 24 });
  });

  it('agrupa en 4h alineadas a medianoche UTC', () => {
    const bars = resample(hours(T0, 12), '4h');
    expect(bars.map((b) => (b.openTime - T0) / HOUR)).toEqual([0, 4, 8]);
    expect(bars[1]).toMatchObject({ open: 5, close: 8.5 });
  });

  it('descarta el último día si todavía no ha terminado', () => {
    expect(resample(hours(T0, 30), '1d')).toHaveLength(1);
  });

  it('descarta el primer día si los datos empiezan a mitad', () => {
    const days = resample(hours(T0 + 5 * HOUR, 19 + 24), '1d');
    expect(days.map((d) => d.openTime)).toEqual([T0 + DAY]);
  });

  it('un hueco dentro del día no rompe el grupo', () => {
    const data = hours(T0, 24).filter((_, i) => i !== 10);
    const [day] = resample(data, '1d');
    expect(day).toMatchObject({ openTime: T0, volume: 23, open: 1, close: 24.5 });
  });

  it('misma temporalidad: copia sin cambios', () => {
    const data = hours(T0, 3);
    const out = resample(data, '1h');
    expect(out).toEqual(data);
    expect(out[0]).not.toBe(data[0]);
  });

  it('rechaza agrupaciones imposibles o no alineables', () => {
    expect(() => resample(hours(T0, 3), '30m')).toThrow(/múltiplo/);
    expect(() => resample(hours(T0, 3), '5h')).toThrow(/no soportada/);
    expect(() => resample(hours(T0, 3), '1w')).toThrow(/no soportada/);
  });

  it('no modifica las velas originales', () => {
    const data = hours(T0, 24);
    const before = JSON.stringify(data);
    resample(data, '1d');
    expect(JSON.stringify(data)).toBe(before);
  });
});
