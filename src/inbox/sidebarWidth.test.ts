import { describe, expect, it } from 'vitest';
import { clampWidth, parseWidth, shownWidth } from './sidebarWidth';

describe('sidebar width', () => {
  it('clamps to the allowed range and rounds', () => {
    expect([100, 300.4, 900].map(clampWidth)).toEqual([192, 300, 512]);
  });

  it('reads a stored width and falls back to the default for missing or garbage values', () => {
    expect(parseWidth('320')).toBe(320);
    expect(parseWidth('4000')).toBe(512);
    expect([null, '', 'wide', 'NaN'].map(parseWidth)).toEqual([224, 224, 224, 224]);
  });

  it('reserves 740 pixels for the queue and reader at the wide breakpoint', () => {
    expect([shownWidth(512, 1100), shownWidth(224, 1100), shownWidth(512, 1440)]).toEqual([
      360, 224, 512,
    ]);
  });
});
