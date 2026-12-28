import { describe, expect, it } from 'bun:test';
import { DOUBTED, hasGap, parseNoteTexts, serializeNoteTexts } from './note-texts.ts';

describe('a record from which notes can be missing', () => {
  it('is a damaged one, one of another version, and one that was written anew after it', () => {
    const damaged = ['', '{', 'null', '3', '[]', '{}', '{"version":2,"texts":{}}', '{"version":1}', '{"version":1,"texts":null}', '{"version":1,"texts":"text"}'];
    expect(damaged.filter((raw) => !hasGap(raw))).toStrictEqual([]);
    for (const raw of damaged) expect(parseNoteTexts(raw).size).toBe(0);
    expect(hasGap(serializeNoteTexts(new Map([['a.md', 'x']]), new Map(), true))).toBe(true);
  });

  it('is none that is whole, and such a one does not speak of a gap', () => {
    const whole = serializeNoteTexts(new Map([['a.md', 'x']]));
    expect([hasGap(whole), whole.includes('gap')]).toEqual([false, false]);
  });

  it('gives a copy from under it a code that no text has', () => {
    expect(DOUBTED).toBe('doubted');
  });
});
