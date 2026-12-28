import { describe, expect, it } from 'bun:test';
import { keptFolders } from '../domain/kept-aside.ts';
import { err, ok } from '../domain/result.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { withFolders } from '../test-helpers/whole-copy-world.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import { createKeptMoves } from './kept-moves.ts';
import type { KeptMoves } from './kept-moves.ts';
import { createNoteTexts } from './note-texts.ts';
import type { NoteTexts } from './note-texts.ts';
import { createOwnWords, removeOwn } from './own-words.ts';
import type { OwnWords } from './own-words.ts';
import type { Files, RemoveFile } from './ports/files.ts';
import type { PruneDisk } from './ports/prune-disk.ts';

const NOTE = 'kb/Mailbox/threads/t1/a.md';
const RECORD = 'kb/Mailbox/.note-texts.json';
const TABLE = 'kb/Mailbox/threads/t1/_attachments/a.xlsx';
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);

type Over = {
  readonly files: FilesFake;
  readonly texts: NoteTexts;
  readonly words: OwnWords;
  readonly removed: string[];
  readonly remove: RemoveFile;
  readonly moves: KeptMoves;
  readonly lists: () => number;
};

const over = async (texts: Readonly<Record<string, string>>, disk: (files: FilesFake) => Files = (files) => files): Promise<Over> => {
  const files = withFolders(createFilesFake({ texts }));
  const seen = disk(files);
  const record = createNoteTexts({ files: seen, kbRoot: 'kb', withArchive: true, logger: createLoggerFake(), now: () => 0 });
  const removed: string[] = [];
  const remove: RemoveFile = async (path) => {
    removed.push(path);
    files.written.delete(path);
    return ok(undefined);
  };
  const moves = createKeptMoves({ files: seen, remove, kbRoot: 'kb' });
  let lists = 0;
  const tree: PruneDisk['tree'] = async (folder) => {
    lists += 1;
    return createPruneDiskFake(files).tree(folder);
  };
  return { files, texts: record, words: createOwnWords({ files: seen, tree, texts: record, moves, kbRoot: 'kb' }), removed, remove, moves, lists: () => lists };
};

describe('what a prune asks of a file before it deletes it', () => {
  it('is whether it is the last text of this tool, and it says so of a note and of another file', async () => {
    const { files, texts, words } = await over({ [NOTE]: 'one\n' });
    files.binary.set(TABLE, bytes('1,2'));
    expect([await words.judge(NOTE), await words.judge(TABLE)]).toEqual(['unknown', 'unknown']);

    await texts.wrote(NOTE, 'one\n');
    await texts.wrote(TABLE, bytes('1,2'));
    expect([await words.judge(NOTE), await words.judge(TABLE)]).toEqual(['own', 'own']);

    files.written.set(NOTE, 'one\nAsk Ben.\n');
    files.binary.set(TABLE, bytes('1,3'));
    expect([await words.judge(NOTE), await words.judge(TABLE)]).toEqual(['changed', 'changed']);
  });

  it('is nothing for a file that is gone, and one that does not read is not known', async () => {
    const { words } = await over({}, (files) => ({
      ...files,
      readText: async (path) => (path === NOTE ? err({ kind: 'read-failed', path, message: 'no rights' }) : files.readText(path)),
    }));

    expect([await words.judge(NOTE), await words.judge('kb/Mailbox/threads/t1/b.md')]).toEqual(['unknown', 'gone']);
  });
});

describe('an old copy in the archive', () => {
  const at = (day: string): string => `kb/_archive/${day}/Mailbox/threads/t1/a.md`;

  it('can go when the same text stands in its note, in what a prune kept, or in a newer copy', async () => {
    for (const other of [NOTE, at('kept'), at('2026-09-11'), at('2026-09-10-2')]) {
      const { words } = await over({ [at('2026-09-10')]: 'mine', [other]: 'mine' });
      expect([other, await words.judge(at('2026-09-10'))]).toEqual([other, 'own']);
    }
  });

  it('does not count on a file that a dry run would have deleted before it', async () => {
    const { words } = await over({ [at('2026-09-10')]: 'mine', [NOTE]: 'mine' });
    words.wouldGo([NOTE]);
    expect(await words.judge(at('2026-09-10'))).toBe('unknown');
  });

  it('stays when only an older copy has its text, or the others have another one, so one of equal copies always stays', async () => {
    const { words } = await over({ [at('2026-09-10')]: 'mine', [at('2026-09-11')]: 'mine', [at('2026-09-12')]: 'other', [NOTE]: 'new' });

    expect([await words.judge(at('2026-09-10')), await words.judge(at('2026-09-11'))]).toEqual(['own', 'unknown']);
  });

  it('is of this tool alone when the note went there as the tool had written it, and not when somebody had changed it', async () => {
    const { files, texts, words } = await over({ [at('2026-09-10')]: 'one\n' });
    await texts.wrote(NOTE, 'one\n');
    await texts.moved(NOTE, at('2026-09-10'));
    expect(await words.judge(at('2026-09-10'))).toBe('own');

    files.written.set(at('2026-09-10'), 'one\nAsk Ben.\n');
    expect(await words.judge(at('2026-09-10'))).toBe('changed');
  });

  it('that is a table can go when the same bytes stand in a newer copy', async () => {
    const { files, words } = await over({ 'kb/_archive/2026-09-11/x.md': '' });
    files.binary.set('kb/_archive/2026-09-10/a.xlsx', bytes('1,2'));
    expect(await words.judge('kb/_archive/2026-09-10/a.xlsx')).toBe('unknown');
    files.binary.set('kb/_archive/2026-09-11/a.xlsx', bytes('1,2'));
    words.lookAgain();
    expect(await words.judge('kb/_archive/2026-09-10/a.xlsx')).toBe('own');
  });
});

describe('the files that a prune keeps', () => {
  const B = 'kb/Mailbox/threads/t1/b.md';

  it('go together to the first folder that has none of them', async () => {
    const { files, words } = await over({ [NOTE]: 'mine', [B]: 'mine too', 'kb/_archive/kept/Mailbox/threads/t1/b.md': 'before' });
    const kept = await words.keepAside([NOTE, B]);

    expect(kept).toEqual(ok(['kb/_archive/kept-2/Mailbox/threads/t1/a.md', 'kb/_archive/kept-2/Mailbox/threads/t1/b.md']));
    expect([files.written.has(NOTE), files.written.has(B)]).toEqual([false, false]);
    expect(files.written.get('kb/_archive/kept-2/Mailbox/threads/t1/b.md')).toBe('mine too');
  });

  it('stay in their place when no folder has room for them, and nothing that is kept is written over', async () => {
    const full = Object.fromEntries(keptFolders().map((name) => [`kb/_archive/${name}/Mailbox/threads/t1/b.md`, `kept in ${name}`]));
    const { files, words, moves } = await over({ [NOTE]: 'mine', [B]: 'mine too', ...full });
    const before = Object.fromEntries(files.written);
    const kept = await words.keepAside([NOTE, B]);

    expect(kept).toEqual(err({ kind: 'write-failed', path: 'kb/_archive/kept', message: 'no free place was found in the kept folders, so the file stays where it is' }));
    expect([Object.fromEntries(files.written), await moves.made()]).toEqual([before, []]);
  });

  it('all come back when the disk does not let one of them go', async () => {
    const { files, words } = await over({ [NOTE]: 'mine', [B]: 'mine too' }, (disk) => ({
      ...disk,
      move: async (from, to) => (from === B ? err({ kind: 'write-failed', path: from, message: 'held open' }) : disk.move(from, to)),
    }));

    expect((await words.keepAside([NOTE, B])).ok).toBe(false);
    expect([...files.written].filter(([path]) => path !== 'kb/.kept-moves.json')).toEqual([
      [B, 'mine too'],
      [NOTE, 'mine'],
    ]);
  });

  it('leave the record of the texts, and a page about the folder is written one time only', async () => {
    const { files, texts, words } = await over({ [NOTE]: 'mine', [B]: 'mine too' });
    await texts.wrote(NOTE, 'one\n');
    await texts.wrote('kb/Mailbox/_index.md', 'index\n');
    await words.keepAside([NOTE]);
    await texts.save();
    expect(files.written.get('kb/Mailbox/.note-texts.json')).not.toContain('a.md');
    expect(files.written.get('kb/_archive/kept/_about.md')).toStartWith('# Old notes with your own words\n');

    files.written.set('kb/_archive/kept/_about.md', 'My page.');
    await words.keepAside([B]);
    expect(files.written.get('kb/_archive/kept/_about.md')).toBe('My page.');
  });

  it('are none when there is nothing to keep, and then no folder is made', async () => {
    const { files, words } = await over({});
    expect(await words.keepAside([])).toEqual(ok([]));
    expect(files.written.size).toBe(0);
  });
});

describe('a delete, whoever asks for it', () => {
  it('takes a text of this tool, a file that is gone, and what a stopped run left of a write', async () => {
    const { files, texts, words, removed, remove } = await over({ [NOTE]: 'one\n' });
    await texts.wrote(NOTE, 'one\n');
    const left = `${NOTE}.~00ff00`;
    files.written.set(left, 'half');
    for (const path of [NOTE, 'kb/Mailbox/none.md', left]) expect(await removeOwn(words, remove, path)).toEqual(ok(undefined));

    expect(removed).toEqual([NOTE, 'kb/Mailbox/none.md', left]);
  });

  it('moves a note that somebody changed a moment ago, or of which nothing is known', async () => {
    const { files, words, removed, remove } = await over({ [NOTE]: 'mine' });
    expect(await removeOwn(words, remove, NOTE)).toEqual(ok(undefined));

    expect(removed).toStrictEqual([]);
    expect(files.written.get('kb/_archive/kept/Mailbox/threads/t1/a.md')).toBe('mine');
  });

  it('fails when such a note could not be moved, so a later run tries again', async () => {
    const { files, words, removed, remove } = await over({ [NOTE]: 'mine' }, (disk) => ({
      ...disk,
      move: async (from) => err({ kind: 'write-failed', path: from, message: 'held open' }),
    }));

    expect(await removeOwn(words, remove, NOTE)).toEqual(err({ kind: 'write-failed', path: NOTE, message: 'held open' }));
    expect([removed, files.written.get(NOTE)]).toEqual([[], 'mine']);
  });

  it('leaves a copy in the archive where it is when somebody may have written in it', async () => {
    const copy = 'kb/_archive/2026-09-10/a.md';
    const { files, words, removed, remove } = await over({ [copy]: 'mine' });
    expect(await removeOwn(words, remove, copy)).toEqual(ok(undefined));

    expect(removed).toStrictEqual([]);
    expect([...files.written.keys()]).toEqual([copy]);
  });

  const older = 'kb/_archive/2026-09-10/a.md';
  const newer = 'kb/_archive/2026-09-12/a.md';

  it('deletes a copy whose text stood in a newer copy, also when that one is deleted first', async () => {
    const { texts, words, removed, remove } = await over({ [older]: 'one\n', [newer]: 'one\n' });
    await texts.wrote(newer, 'one\n');
    expect([await words.judge(newer), await words.judge(older)]).toEqual(['own', 'own']);
    for (const path of [newer, older]) await removeOwn(words, remove, path);

    expect(removed).toEqual([newer, older]);
  });

  it('leaves such a copy when somebody wrote in it since', async () => {
    const { files, words, removed, remove } = await over({ [older]: 'one\n', [newer]: 'one\n' });
    await words.judge(older);
    files.written.set(older, 'one\nAsk Ben.\n');
    await removeOwn(words, remove, older);

    expect(removed).toStrictEqual([]);
    expect(files.written.has(older)).toBe(true);
  });
});

describe('a file of which nobody knows, when the person asks to delete it too', () => {
  const copyAt = (day: string): string => `kb/_archive/${day}/a.md`;

  it('goes with the text that it had then, and is moved when somebody wrote in it since', async () => {
    const { files, words, removed, remove } = await over({ [NOTE]: 'one', [TABLE.replace('.xlsx', '.md')]: 'two' });
    const other = TABLE.replace('.xlsx', '.md');
    expect([await words.letGo(NOTE), await words.letGo(other)]).toEqual([true, true]);
    files.written.set(other, 'two and mine');
    for (const path of [NOTE, other]) await removeOwn(words, remove, path);

    expect(removed).toEqual([NOTE]);
    expect(files.written.get(other.replace('kb/', 'kb/_archive/kept/'))).toBe('two and mine');
  });

  it('stays when it does not read', async () => {
    const { words } = await over({ [NOTE]: 'one' }, (files) => ({ ...files, readText: async (path) => err({ kind: 'read-failed', path, message: 'held open' }) }));
    expect(await words.letGo(NOTE)).toBe(false);
  });

  it('is not known to have no record while that record does not read', async () => {
    const { words } = await over({ [NOTE]: 'one' }, (files) => ({
      ...files,
      readText: async (path) => (path === RECORD ? err({ kind: 'read-failed', path, message: 'held open' }) : files.readText(path)),
    }));
    expect(await words.judge(NOTE)).toBe('unread');
  });

  it('is not known to have no record when its record was damaged, also after that record was written anew', async () => {
    for (const damaged of ['{"version":1,"texts":{"thr', '', '{"version":2,"texts":{}}', '[]', 'null', '{"version":1}']) {
      const { files, texts, words } = await over({ [NOTE]: 'mine', [RECORD]: damaged });
      expect(await words.judge(NOTE)).toBe('unread');
      files.written.set('kb/Mailbox/_index.md', 'drawn');
      await texts.wrote('kb/Mailbox/_index.md', 'drawn');
      await texts.save();
      const next = await over(Object.fromEntries(files.written));
      expect([await next.words.judge(NOTE), await next.words.judge('kb/Mailbox/_index.md')]).toEqual(['unread', 'own']);
    }
  });

  it('counts as changed when it went to the archive from under a damaged record', async () => {
    const { files, texts, words } = await over({ [NOTE]: 'mine', [RECORD]: '{' });
    await files.move(NOTE, copyAt('2026-09-10'));
    await texts.moved(NOTE, copyAt('2026-09-10'));
    expect(await words.judge(copyAt('2026-09-10'))).toBe('changed');
  });
});

describe('a copy that is known to be changed', () => {
  const [older, newer] = ['kb/_archive/2026-09-10/a.md', 'kb/_archive/2026-09-12/a.md'];

  it('does not go for the same text in a copy of which nobody knows, or in one of this tool', async () => {
    const { texts, words } = await over({ [older]: 'mine', [newer]: 'mine' });
    await texts.wrote(older, 'one');
    expect([await words.judge(older), await words.judge(newer)]).toEqual(['changed', 'unknown']);
    await texts.wrote(newer, 'mine');
    expect([await words.judge(older), await words.judge(newer)]).toEqual(['changed', 'own']);
  });

  it('goes for a copy that is known to be changed too, and for one that a prune kept', async () => {
    const { texts, words } = await over({ [older]: 'mine', [newer]: 'mine' });
    for (const path of [older, newer]) await texts.wrote(path, 'one');
    expect([await words.judge(older), await words.judge(newer)]).toEqual(['own', 'changed']);

    const kept = await over({ [older]: 'mine', 'kb/_archive/kept-2/a.md': 'mine' });
    await kept.texts.wrote(older, 'one');
    expect(await kept.words.judge(older)).toBe('own');
  });
});

describe('the look over many old copies', () => {
  it('lists the archive one time and reads each copy at most twice', async () => {
    const days = Array.from({ length: 28 }, (_, at) => `kb/_archive/2026-09-${String(at + 1).padStart(2, '0')}/a.md`);
    const reads: string[] = [];
    const { words, lists } = await over(Object.fromEntries(days.map((path) => [path, `text of ${path}`])), (files) => ({
      ...files,
      readText: async (path) => {
        reads.push(path);
        return files.readText(path);
      },
    }));
    for (const path of days) expect(await words.judge(path)).toBe('unknown');

    expect(lists()).toBe(1);
    expect(Math.max(...days.map((path) => reads.filter((one) => one === path).length))).toBeLessThanOrEqual(2);
  });

  it('sees what a sync changed when it looks again, with the files that the prune listed', async () => {
    const [older, newer] = ['kb/_archive/2026-09-10/a.md', 'kb/_archive/2026-09-12/a.md'];
    const { files, words } = await over({ [older]: 'same', [newer]: 'other' });
    expect(await words.judge(older)).toBe('unknown');
    files.written.set(newer, 'same');
    words.lookAgain();
    expect(await words.judge(older)).toBe('own');
    words.lookAgain([older]);
    expect(await words.judge(older)).toBe('unknown');
  });
});

describe('the look at the other places', () => {
  const [older, newer] = ['kb/_archive/2026-09-10/a.md', 'kb/_archive/2026-09-12/a.md'];

  it('counts on no place that is gone or has another text by now', async () => {
    for (const now of [undefined, 'another']) {
      const { files, words } = await over({ [older]: 'same', [newer]: 'same' });
      await words.judge(older);
      if (now === undefined) files.written.delete(newer);
      else files.written.set(newer, now);
      expect(await words.judge(older)).toBe('unknown');
    }
  });

  it('forgets that a copy could go when it cannot any more', async () => {
    const { files, words, removed, remove } = await over({ [older]: 'same', [newer]: 'same' });
    expect(await words.judge(older)).toBe('own');
    files.written.set(newer, 'another');
    expect(await words.judge(older)).toBe('unknown');
    await removeOwn(words, remove, older);
    expect(removed).toStrictEqual([]);
  });

  it('sees a note that this run put out of the way', async () => {
    const { texts, words } = await over({ [NOTE]: 'mine', 'kb/_archive/2026-09-10/Mailbox/threads/t1/a.md': 'mine' });
    await texts.wrote('kb/_archive/2026-09-10/Mailbox/threads/t1/a.md', 'one');
    expect(await words.judge('kb/_archive/2026-09-10/Mailbox/threads/t1/a.md')).toBe('changed');
    await words.keepAside([NOTE]);
    expect(await words.judge('kb/_archive/2026-09-10/Mailbox/threads/t1/a.md')).toBe('own');
  });
});

describe('a move that cannot be written down', () => {
  it('is not made, and the next one is not held up by it', async () => {
    let isFull = true;
    const { files, words } = await over({ [NOTE]: 'mine' }, (disk) => ({
      ...disk,
      writeText: async (path, text) => (isFull && path === 'kb/.kept-moves.json' ? err({ kind: 'write-failed', path, message: 'full' }) : disk.writeText(path, text)),
    }));
    expect((await words.keepAside([NOTE])).ok).toBe(false);
    expect(files.written.get(NOTE)).toBe('mine');
    isFull = false;
    expect((await words.keepAside([NOTE])).ok).toBe(true);
    expect(files.written.has(NOTE)).toBe(false);
  });
});
