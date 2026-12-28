import { describe, expect, it } from 'bun:test';
import { archiveUnits, copyUnits } from './prune-folders.ts';

describe('the copies of a day folder of the archive, one by one', () => {
  it('have the path of the copy in their row, and what the keep list asks for from the folder', () => {
    const [day] = archiveUnits('kb', [{ name: '2026-10-13-2', files: ['kb/_archive/2026-10-13-2/Mailbox/a.md', 'kb/_archive/2026-10-13-2/b.md'] }]);
    const units = day === undefined ? [] : copyUnits('kb', day);

    expect(units.map(({ row, note, files }) => [row.key, row.path, note, files])).toEqual([
      ['2026-10-13-2/Mailbox/a.md', '_archive/2026-10-13-2/Mailbox/a.md', '_archive/2026-10-13-2/Mailbox/a.md', ['kb/_archive/2026-10-13-2/Mailbox/a.md']],
      ['2026-10-13-2/b.md', '_archive/2026-10-13-2/b.md', '_archive/2026-10-13-2/b.md', ['kb/_archive/2026-10-13-2/b.md']],
    ]);
    expect(units.every(({ facts }) => facts === day?.facts)).toBe(true);
  });
});
