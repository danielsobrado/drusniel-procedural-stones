import { describe, expect, it } from 'vitest';
import { raise } from '../src/world/raise';

const sources = import.meta.glob(['../src/world/**/*.ts', '../src/mining/**/*.ts'], { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

describe('powers', () => {
  it('come out as expected', () => {
    expect(raise(3, 4)).toBe(81);
    expect(raise(2, -3)).toBe(0.125);
    expect(raise(0, 0.7)).toBe(0);
    expect(raise(5, 0)).toBe(1);
    expect(raise(9, 0.5)).toBeCloseTo(3, 12);
  });

  it('are left to one function wherever rock is shaped, as engines round them differently', () => {
    expect(Object.keys(sources).length).toBeGreaterThan(50);
    const own = Object.entries(sources).flatMap(([file, text]) =>
      text.split('\n').filter((line) => /Math\.pow\(|\w \*\* (?!2\b)|\) \*\* (?!2\b)/.test(line.replace(/\b\d+ \*\* \d+/g, '')) && !/^\s*(\/?\*|\/\/)/.test(line)).map((line) => `${file}: ${line.trim()}`));
    expect(own).toEqual([]);
  });
});
