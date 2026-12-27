import { describe, expect, it } from 'bun:test';
import { archivePlaceOf, keptFolders, newerPlaces } from './kept-aside.ts';

describe('the place of a copy in the archive', () => {
  it('is its day folder and the path that it had in the knowledge base', () => {
    expect(archivePlaceOf('_archive/2026-10-13-2/To Do/Tasks/Send.md')).toEqual({ folder: '2026-10-13-2', path: 'To Do/Tasks/Send.md' });
  });

  it('is none outside a day folder', () => {
    for (const path of ['_archive/kept/a.md', '_archive/2026-10-13', '_archive/x2026-10-13/a.md', '_archive/2026-10-13x/a.md', 'Mailbox/2026-10-13/a.md'])
      expect(archivePlaceOf(path)).toBeUndefined();
  });
});

describe('where the text of an old copy can stand too', () => {
  it('is its note, what a prune kept, and each later day folder, by the day and then by its number', () => {
    const folders = ['2026-10-12', '2026-10-13', '2026-10-13-2', '2026-10-13-3', '2026-10-13-10', '2026-10-14', 'kept', 'kept-2', 'kept by hand', 'my kept', 'notes'];

    expect(newerPlaces('2026-10-13-2', folders)).toEqual(['', '_archive/2026-10-13-3/', '_archive/2026-10-13-10/', '_archive/2026-10-14/', '_archive/kept/', '_archive/kept-2/']);
    expect(newerPlaces('2026-10-13', ['2026-10-13', '2026-10-13-2'])).toEqual(['', '_archive/2026-10-13-2/']);
  });
});

describe('the folders for what a prune kept', () => {
  it('are a hundred, the first one with no number', () => {
    const folders = keptFolders();
    expect([folders.length, folders[0], folders[1], folders.at(-1)]).toEqual([100, 'kept', 'kept-2', 'kept-100']);
  });
});
