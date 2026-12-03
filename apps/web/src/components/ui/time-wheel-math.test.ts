import { describe, expect, it } from 'vitest';
import { formatTime12, parseTime24, toTime24 } from './time-wheel-math';

describe('time wheel math', () => {
  it('converts 12h parts to canonical 24h strings', () => {
    expect(toTime24({ hour12: 12, minute: 0, period: 'AM' })).toBe('00:00');
    expect(toTime24({ hour12: 12, minute: 30, period: 'PM' })).toBe('12:30');
    expect(toTime24({ hour12: 1, minute: 0, period: 'PM' })).toBe('13:00');
    expect(toTime24({ hour12: 9, minute: 5, period: 'PM' })).toBe('21:05');
    expect(toTime24({ hour12: 11, minute: 59, period: 'PM' })).toBe('23:59');
    expect(toTime24({ hour12: 7, minute: 0, period: 'AM' })).toBe('07:00');
  });

  it('clamps out-of-range parts', () => {
    expect(toTime24({ hour12: 0, minute: -4, period: 'AM' })).toBe('01:00');
    expect(toTime24({ hour12: 13, minute: 75, period: 'PM' })).toBe('12:59');
  });

  it('parses 24h strings into 12h parts', () => {
    expect(parseTime24('21:05')).toEqual({ hour12: 9, minute: 5, period: 'PM' });
    expect(parseTime24('00:00')).toEqual({ hour12: 12, minute: 0, period: 'AM' });
    expect(parseTime24('12:30')).toEqual({ hour12: 12, minute: 30, period: 'PM' });
    expect(parseTime24('11:59')).toEqual({ hour12: 11, minute: 59, period: 'AM' });
    expect(parseTime24('7:00')).toEqual({ hour12: 7, minute: 0, period: 'AM' });
  });

  it('rejects malformed strings', () => {
    expect(parseTime24('')).toBeNull();
    expect(parseTime24('24:00')).toBeNull();
    expect(parseTime24('12:60')).toBeNull();
    expect(parseTime24('9pm')).toBeNull();
  });

  it('round-trips every minute of the day', () => {
    for (let total = 0; total < 24 * 60; total += 1) {
      const value = `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
      expect(toTime24(parseTime24(value)!)).toBe(value);
    }
  });

  it('formats 12h labels', () => {
    expect(formatTime12('21:05')).toBe('9:05 PM');
    expect(formatTime12('00:00')).toBe('12:00 AM');
    expect(formatTime12('13:00')).toBe('1:00 PM');
    expect(formatTime12('nope')).toBe('9:00 AM');
  });
});
