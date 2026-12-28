// Each note that a prune moved out of the way is named by that run or by the next one, wherever the first one was stopped.
import { describe, expect, it } from 'bun:test';
import { digestOf } from '../domain/aside-ledger.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf } from '../test-helpers/killed-files.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { wholeCopy, withFolders } from '../test-helpers/whole-copy-world.ts';
import { EXIT_DONE, EXIT_STOPPED } from './exit-code.ts';

const LIST = 'kb/.kept-moves.json';
const threadsOf = (files: FilesFake, folder: string): ReadonlyArray<string> =>
  [...files.written.keys()].filter((path) => path.startsWith(`kb/${folder}/`) && path.includes('/threads/') && path.endsWith('.md'));

const withWords = async (): Promise<{ readonly files: FilesFake; readonly notes: ReadonlyArray<string> }> => {
  const files = await wholeCopy();
  const notes = [...threadsOf(files, 'Mailbox'), ...threadsOf(files, 'Group inboxes')];
  for (const path of notes) files.written.set(path, `${files.written.get(path) ?? ''}\nAsk Ben.\n`);
  return { files, notes };
};

const inKept = (files: FilesFake): number => [...files.written.keys()].filter((path) => path.startsWith('kb/_archive/kept/') && !path.endsWith('_about.md')).length;
const SAYS = [' changed by hand moved to _archive/kept/', ' changed by hand that an earlier run had moved to _archive/kept/'];
// The changed notes that a line of the prune counts as moved, by this run or by an earlier one.
const namedIn = (line: string): number =>
  line
    .split(', ')
    .filter((part) => SAYS.some((says) => part.includes(says)))
    .reduce((sum, part) => sum + Number.parseInt(part, 10), 0);

describe('a changed note that a prune moved', () => {
  it('is named one time by a prune that gets to its end, and the list of moves is gone', async () => {
    const { files, notes } = await withWords();
    const { shown } = await prune(files);
    expect(notes.length).toBeGreaterThan(1);
    expect([shown.includes('prune: 0 pruned'), inKept(files), files.written.has(LIST)]).toEqual([false, notes.length, false]);
    expect((await prune(files)).shown).not.toContain('changed by hand');
  });

  it('is named by the next prune with its path, when the disk refused the state after the move', async () => {
    const { files, notes } = await withWords();
    const [note = ''] = notes;
    const stopped = await prune(files, { refuse: 'kb/Mailbox/.sync-state.json' });
    expect([stopped.exit, inKept(files)]).toEqual([EXIT_STOPPED, 1]);

    const { exit, shown, rows } = await prune(files);
    const place = note.replace('kb/', '_archive/kept/');
    expect(exit).toBe(EXIT_DONE);
    expect(shown).toContain('earlier run: 0 pruned, 0 kept by a rule, 0 bytes freed, 1 changed by hand that an earlier run had moved to _archive/kept/ (');
    expect(shown).toContain(`${note.slice(3)} (somebody changed it, and an earlier run moved it to ${place})`);
    expect(rows).toContain(`"archive_path":"${place}"`);
    expect((await prune(files)).shown).not.toContain('earlier run');
  });

  it('is named by the next prune wherever a kill came, and a dry run before it does not forget it', async () => {
    const { files: start } = await withWords();
    const whole = { most: Infinity, steps: 0 };
    await prune(withFolders(copyOf(start)), { stop: whole });
    const unnamed: string[] = [];
    for (let most = 1; most < whole.steps; most += 1) {
      const files = withFolders(copyOf(start));
      const killed = await prune(files, { stop: { most, steps: 0 } });
      const moved = inKept(files);
      const before = namedIn(killed.shown.split('\n').findLast((line) => line.startsWith('prune: ')) ?? '');
      await prune(files, { dryRun: true });
      const { shown } = await prune(files);
      const total = namedIn(shown.split('\n').findLast((line) => line.startsWith('prune: ')) ?? '');
      if (before === 0 && total !== inKept(files)) unnamed.push(`killed after ${most}: ${moved} moved, ${total} named of ${inKept(files)}`);
    }
    expect(whole.steps).toBeGreaterThan(10);
    expect(unnamed).toStrictEqual([]);
  });
});

describe('the moves of several files', () => {
  it('are all named when files that an older prune owes are moved in the same moment', async () => {
    const files = withFolders(createFilesFake());
    const paths = ['a', 'b', 'c'].map((name) => `kb/Mailbox/threads/t1/${name}.md`);
    for (const path of paths) files.written.set(path, `mine ${path}`);
    const owed = paths.map((path) => [path, { cause: 'write-failed: EBUSY', since: '2026-12-01T09:00:00Z', digest: digestOf(`mine ${path}`), action: 'delete' }]);
    files.written.set('kb/.sync-aside.json', JSON.stringify(Object.fromEntries(owed)));
    const { shown } = await prune(files, { slow: true });

    expect(inKept(files)).toBe(3);
    for (const path of paths) expect(shown).toContain(path.replace('kb/', '_archive/kept/'));
    expect((await prune(files)).shown).not.toContain('changed by hand');
  });

  it('are counted one time after two kills', async () => {
    const { files: start, notes } = await withWords();
    const wrong: string[] = [];
    for (let first = 1; first <= 8; first += 1)
      for (let second = 1; second <= 8; second += 1) {
        const files = withFolders(copyOf(start));
        const said = [await prune(files, { stop: { most: first, steps: 0 } }), await prune(files, { stop: { most: second, steps: 0 } }), await prune(files)];
        const counts = said.map(({ shown }) => namedIn(shown.split('\n').findLast((line) => line.startsWith('prune: ')) ?? ''));
        if (counts[2] !== notes.length) wrong.push(`${first}, ${second}: ${counts.join(' ')}`);
      }
    expect(wrong).toStrictEqual([]);
  });
});

describe('--delete-unknown over a damaged record', () => {
  it('deletes no note of that source, and says why', async () => {
    for (const damaged of ['{"version":1,"texts":{"thr', '', '{"version":2,"texts":{}}']) {
      const { files, notes } = await withWords();
      files.written.set('kb/Mailbox/.note-texts.json', damaged);
      const mail = notes.filter((path) => path.startsWith('kb/Mailbox/'));
      for (const time of ['first', 'second']) {
        const { shown } = await prune(files, { deleteUnknown: true });
        expect([time, mail.filter((path) => !files.written.has(path))]).toEqual([time, []]);
        expect(shown).toMatch(/^Mailbox: 0 pruned, .* 1 kept since the record of their texts is damaged or cannot be read \(/m);
      }
    }
  });

  it('keeps words that two runs could lose, when a newer copy with no record holds them too', async () => {
    const files = withFolders(createFilesFake({ texts: { 'kb/_archive/2026-09-01/a.md': 'mine', 'kb/_archive/2026-09-02/a.md': 'mine' } }));
    files.written.set('kb/.note-texts.json', JSON.stringify({ version: 1, texts: { '_archive/2026-09-01/a.md': 'another' } }));
    await prune(files);
    await prune(files, { deleteUnknown: true });

    expect(files.written.get('kb/_archive/2026-09-01/a.md')).toBe('mine');
  });

  it('keeps one of two equal texts when the older one is under a damaged record and nobody knows the other', async () => {
    const [copy, picked] = ['kb/_archive/2026-09-01/Picked/Files/a.md', 'kb/Picked/Files/a.md'];
    for (const runs of [[true], [false, true], [true, true]]) {
      const files = withFolders(createFilesFake({ texts: { [copy]: 'mine', [picked]: 'mine', 'kb/.note-texts.json': '{"version":1,"tex' } }));
      for (const deleteUnknown of runs) await prune(files, { deleteUnknown });
      expect([runs, files.written.get(copy)]).toEqual([runs, 'mine']);
    }
  });
});
