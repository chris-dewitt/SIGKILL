import { describe, expect, it } from 'vitest';
import { chapterName, titleRows } from '../src/cards.js';
import { LIBRARY } from '../src/library.js';

describe('the title card', () => {
  it('fits every chapter on a portrait phone, in block capitals where it can', () => {
    for (const { adventure } of LIBRARY) {
      const caption = chapterName(adventure.number);
      const rows = titleRows(adventure.title, caption, 34);
      for (const row of rows) expect(row.length, `${adventure.title}: ${row}`).toBeLessThanOrEqual(34);
      // Five rows of block capitals, or a three-row frame for a name too long for them.
      const art = rows.filter((row) => row.trim().length > 0 && row.trim() !== caption);
      expect(art.length, adventure.title).toBeGreaterThanOrEqual(3);
    }
  });

  it('drops "The" and says which chapter it is, not what it teaches', () => {
    const rows = titleRows('The Archive', chapterName(2), 34);
    expect(rows.join('\n')).not.toMatch(/THE/);
    expect(rows.some((row) => row.trim() === 'Chapter Two')).toBe(true);
  });

  it('names every chapter in words', () => {
    expect(LIBRARY.map(({ adventure }) => chapterName(adventure.number))).toEqual([
      'Chapter One', 'Chapter Two', 'Chapter Three', 'Chapter Four',
      'Chapter Five', 'Chapter Six', 'Chapter Seven',
    ]);
  });

  it('spells out a name too long for block capitals, readably, in a frame', () => {
    const rows = titleRows('The Containment', 'Models', 34);
    expect(rows.join('\n')).toContain('C O N T A I N M E N T');
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(34);
  });

  it('frames a name too long for capitals rather than clipping it', () => {
    const rows = titleRows('The Extraordinarily Long', 'x', 20);
    expect(rows.join('\n')).toContain('E X T R A');
    for (const row of rows) expect(row.length).toBeLessThanOrEqual(60);
  });
});
