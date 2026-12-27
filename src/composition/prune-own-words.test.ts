// What a prune of the wired program does with the words of a person, over one source of each kind.
import { describe, expect, it } from 'bun:test';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { copyOf } from '../test-helpers/killed-files.ts';
import { prune } from '../test-helpers/prune-world.ts';
import { wholeCopy, withFolders } from '../test-helpers/whole-copy-world.ts';
import { EXIT_DONE, EXIT_DONE_WITH_FAILURES } from './exit-code.ts';

const OLD =
  /^kb\/(?:Mailbox\/threads|Calendar\/2026|Chats\/Budget\/2026|SharePoint sites\/Papers\/(?:Documents|Specs)\/[^_]|Group inboxes\/Finance\/threads|Teams\/Leads\/General\/2026|OneNote\/Notes\/Meetings)/;

// The notes of the copy that are old enough for the prune.
const oldNotes = (files: FilesFake): ReadonlyArray<string> => [...files.written.keys()].filter((path) => OLD.test(path) && path.endsWith('.md') && !path.endsWith('/_index.md'));

const mineIn = (path: string): string => `Ask Ben about ${path}.`;

const writeIn = (files: FilesFake, paths: ReadonlyArray<string>): void => {
  for (const path of paths) files.written.set(path, `${files.written.get(path) ?? ''}\n${mineIn(path)}\n`);
};

const keptPlace = (path: string): string => path.replace('kb/', 'kb/_archive/kept/');

const lost = (files: FilesFake, paths: ReadonlyArray<string>): ReadonlyArray<string> => {
  const all = [...files.written.values()].join('\n');
  return paths.filter((path) => !all.includes(mineIn(path)));
};

const onDisk = (files: FilesFake): Record<string, string> => Object.fromEntries([...files.written].filter(([path]) => !path.endsWith('.jsonl')));

// The same, each record by what it says. A run that is killed between a state and its cursor file costs the next sync a whole
// read of the source, and one before it saved the record of its texts a spare copy of a page, with a prune as without one. So
// neither of these files counts here. The page of one chat or channel can keep the line of a deleted note until something of it
// changes, with a prune as before.
const NOT_COUNTED = /\/\.(?:sync-cursor|note-texts)\.json$|^kb\/(?:Chats\/Budget|Teams\/Leads\/General)\/_index\.md$/;

const contents = (files: FilesFake): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(onDisk(files))
      .filter(([path]) => !NOT_COUNTED.test(path))
      .map(([path, text]): [string, unknown] => [path, path.endsWith('.json') ? JSON.parse(text) : text])
  );

const again = (files: FilesFake): FilesFake => withFolders(copyOf(files));

describe('a prune of the whole program, over a copy in which somebody wrote', () => {
  it('has old notes of seven kinds of source to go by', async () => {
    const kinds = new Set(oldNotes(await wholeCopy()).map((path) => path.split('/')[1]));
    expect([...kinds].toSorted((one, other) => one?.localeCompare(other ?? '') ?? 0)).toEqual([
      'Calendar',
      'Chats',
      'Group inboxes',
      'Mailbox',
      'OneNote',
      'SharePoint sites',
      'Teams',
    ]);
  });

  it('moves each of these notes to the folder that no prune looks at, just as it was, and says so', async () => {
    const files = await wholeCopy();
    const notes = oldNotes(files);
    writeIn(files, notes);
    const before = new Map(notes.map((path) => [path, files.written.get(path)]));
    const { exit, shown } = await prune(files);

    expect(exit).toBe(EXIT_DONE);
    expect(notes.filter((path) => files.written.has(path))).toStrictEqual([]);
    expect(notes.map((path) => files.written.get(keptPlace(path)))).toEqual([...before.values()]);
    expect(shown).toContain(`${notes.length} changed by hand moved to _archive/kept/ (`);
    expect(files.written.get('kb/_archive/kept/_about.md')).toContain('No clean-up looks at this folder again.');
  });

  it('deletes the notes in which nobody wrote, and keeps only the other ones', async () => {
    const files = await wholeCopy();
    const notes = oldNotes(files);
    const mine = notes.filter((_, at) => at % 2 === 0);
    writeIn(files, mine);
    await prune(files);

    expect(notes.filter((path) => files.written.has(path))).toStrictEqual([]);
    expect(notes.filter((path) => files.written.has(keptPlace(path)))).toEqual(mine);
  });

  it('keeps a note in its place, and its state, when no record says whether somebody wrote in it', async () => {
    const files = await wholeCopy();
    const notes = oldNotes(files);
    for (const path of [...files.written.keys()]) if (path.endsWith('/.note-texts.json')) files.written.delete(path);
    const before = notes.map((path) => files.written.get(path));
    const { exit, shown } = await prune(files);

    expect(exit).toBe(EXIT_DONE);
    expect(notes.map((path) => files.written.get(path))).toEqual(before);
    expect(shown).toContain('prune: 0 pruned');
    expect(shown).toContain('kept since nobody knows whether somebody wrote in them');
    expect([...files.written.keys()].filter((path) => path.startsWith('kb/_archive/'))).toStrictEqual([]);
  });

  it('says in a dry run what it would do, and does nothing', async () => {
    const files = await wholeCopy();
    const notes = oldNotes(files);
    writeIn(files, notes);
    const before = onDisk(files);
    const { shown } = await prune(files, { dryRun: true });

    expect(onDisk(files)).toEqual(before);
    expect(shown).toContain(`${notes.length} changed by hand to move to _archive/kept/ (`);
    for (const path of notes) expect(shown).toContain(`  keep   ${path.slice(3)} (somebody changed it, so it goes to _archive/kept/ and is not deleted)`);
  });

  it('finds nothing more the next time', async () => {
    const files = await wholeCopy();
    writeIn(files, oldNotes(files));
    await prune(files);
    const before = onDisk(files);
    const { exit, shown } = await prune(files);

    expect([exit, onDisk(files)]).toEqual([EXIT_DONE, before]);
    expect(shown).toContain('prune: 0 pruned, 3 kept by a rule, 0 bytes freed');
  });

  it('keeps a note whole, and ends with failures, when the disk does not let it go, and the next prune moves it', async () => {
    const files = await wholeCopy();
    const [held = '', ...rest] = oldNotes(files);
    writeIn(files, [held, ...rest]);
    const mine = files.written.get(held);
    const { exit, shown } = await prune(files, { held });

    expect([exit, files.written.get(held)]).toEqual([EXIT_DONE_WITH_FAILURES, mine]);
    expect(shown).toContain('1 changed by hand not moved, so kept for the next prune');
    expect((await prune(files)).exit).toBe(EXIT_DONE);
    expect([files.written.has(held), files.written.get(keptPlace(held))]).toEqual([false, mine]);
  });

  it('loses no word at whatever step it is killed, and the next one ends as if nothing had happened', async () => {
    const start = await wholeCopy();
    const notes = oldNotes(start);
    const mine = notes.filter((_, at) => at % 2 === 0);
    writeIn(start, mine);
    const whole = again(start);
    const stop = { most: Infinity, steps: 0 };
    await prune(whole, { stop });
    expect(stop.steps).toBeGreaterThan(20);
    const end = contents(whole);

    for (let most = 0; most < stop.steps; most += 1) {
      const files = again(start);
      const first = await prune(files, { stop: { most, steps: 0 } });
      expect([most, first.exit, lost(files, mine)]).toEqual([most, 'killed', []]);
      await prune(files);
      expect([most, contents(files)]).toEqual([most, end]);
    }
  });

  it('puts a note that came back from Microsoft, and was written in again, beside the one that it kept before', async () => {
    const files = await wholeCopy();
    const [note = ''] = oldNotes(files);
    writeIn(files, [note]);
    const first = files.written.get(note) ?? '';
    files.written.set(keptPlace(note), 'My words of last year.\n');
    await prune(files);

    expect(files.written.get(keptPlace(note))).toBe('My words of last year.\n');
    expect(files.written.get(note.replace('kb/', 'kb/_archive/kept-2/'))).toBe(first);
  });
});
