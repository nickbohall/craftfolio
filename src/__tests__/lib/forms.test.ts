import { fromDateString, parseAmount, toDateString } from '../../lib/forms';

describe('dates', () => {
  it('keeps the day whatever the time of day', () => {
    expect(toDateString(new Date(2026, 5, 10, 0, 0))).toBe('2026-06-10');
    expect(toDateString(new Date(2026, 5, 10, 23, 59))).toBe('2026-06-10');
  });
  it('round-trips', () => {
    for (const d of ['2026-01-01', '2026-03-08', '2026-12-31']) expect(toDateString(fromDateString(d))).toBe(d);
  });
});

describe('parseAmount', () => {
  it.each([['4.5', 4.5], ['4,5', 4.5], ['1,200', 1200], ['1,200.5', 1200.5], ['.5', 0.5], [' 3 ', 3], ['0', 0]])('reads %s', (text, n) => {
    expect(parseAmount(text)).toBe(n);
  });
  it('treats blank as not set', () => expect(parseAmount('  ')).toBeNull());
  it.each(['abc', '2h30', '-5', '1e23', '4.5.1', '1000000'])('rejects %s', (text) => expect(parseAmount(text)).toBeUndefined());
});
