import { describe, expect, it } from 'bun:test';
import { isAsidePath, movedAsideLine, parseMovedAside } from './moved-aside.ts';
import { newNoteLine, parseNewNotes } from './new-notes.ts';

const MOVE = { path: 'People/a.md', aside: '_archive/2026-09-10/People/a.md', day: '2026-09-10', source: 'people' };

describe('the line of a file that goes to the archive', () => {
  it('reads as it was written, beside the lines of new notes, which say nothing of it', () => {
    const note = newNoteLine({ path: 'People/b.md', code: 'a'.repeat(32), day: '2026-09-10', source: 'people' });
    const text = movedAsideLine(MOVE) + note;
    expect(parseMovedAside(text)).toEqual([MOVE]);
    expect(parseNewNotes(text).map(({ path }) => path)).toEqual(['People/b.md']);
  });

  it('says nothing when it is cut, damaged, or names another place', () => {
    const bad = [
      { path: 7 },
      { aside: 7 },
      { day: 7 },
      { source: 7 },
      { path: 'a.md' },
      { path: '../People/a.md' },
      { aside: 'People/a.md' },
      { aside: '_archive/../../a.md' },
      { day: 'x' },
      { day: '2026-09-101' },
      { day: 'x2026-09-10' },
    ];
    const lines = [...bad.map((over) => JSON.stringify({ ...MOVE, ...over })), movedAsideLine(MOVE).slice(0, -4), 'null', '7', ''];
    expect(parseMovedAside(lines.join('\n'))).toStrictEqual([]);
    expect([isAsidePath('_archive/a.md'), isAsidePath('x/_archive/a.md')]).toEqual([true, false]);
  });
});
