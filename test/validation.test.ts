import { findGaps, validateCandle } from '../src/collector/validation';
import { candle, HOUR, T0 } from './helpers';

describe('validateCandle', () => {
  it('acepta una vela coherente', () => {
    expect(validateCandle(candle(T0), HOUR)).toBeNull();
  });

  it.each([
    ['máximo menor que mínimo', { high: 80, low: 90, open: 85, close: 85 }],
    ['apertura fuera del rango', { open: 120 }],
    ['cierre fuera del rango', { close: 80 }],
    ['precio mínimo <= 0', { low: 0 }],
    ['volumen negativo', { volume: -1 }],
    ['valores no numéricos', { close: Number.NaN }],
  ])('rechaza: %s', (reason, overrides) => {
    expect(validateCandle(candle(T0, overrides), HOUR)).toBe(reason);
  });

  it('rechaza velas desalineadas con su temporalidad', () => {
    expect(validateCandle(candle(T0 + 60_000), HOUR)).toBe('apertura desalineada');
  });

  it('no exige alineación a las velas semanales', () => {
    const monday = Date.UTC(2024, 0, 1);
    expect(validateCandle(candle(monday), 7 * 24 * HOUR)).toBeNull();
  });
});

describe('findGaps', () => {
  it('serie completa → sin huecos', () => {
    expect(findGaps([T0, T0 + HOUR, T0 + 2 * HOUR], HOUR)).toEqual([]);
  });

  it('detecta un hueco de dos velas', () => {
    expect(findGaps([T0, T0 + 3 * HOUR, T0 + 4 * HOUR], HOUR)).toEqual([
      { from: T0 + HOUR, to: T0 + 2 * HOUR, missing: 2 },
    ]);
  });

  it('series vacías o de un elemento no tienen huecos', () => {
    expect(findGaps([], HOUR)).toEqual([]);
    expect(findGaps([T0], HOUR)).toEqual([]);
  });
});
