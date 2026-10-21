import { isClosed, parseTimeframe } from '../src/market/timeframe';

describe('parseTimeframe', () => {
  it.each([
    ['1m', 60_000],
    ['15m', 900_000],
    ['1h', 3_600_000],
    ['4h', 14_400_000],
    ['1d', 86_400_000],
    ['1w', 604_800_000],
  ])('%s → %d ms', (tf, ms) => {
    expect(parseTimeframe(tf)).toBe(ms);
  });

  it.each(['', '1M', 'h', '0h', '1.5h', '1 h'])('rechaza "%s"', (tf) => {
    expect(() => parseTimeframe(tf)).toThrow();
  });
});

describe('isClosed', () => {
  const hour = 3_600_000;
  it('la vela en curso no está cerrada', () => {
    expect(isClosed(0, hour, hour - 1)).toBe(false);
  });
  it('la vela está cerrada justo al terminar su periodo', () => {
    expect(isClosed(0, hour, hour)).toBe(true);
  });
});
