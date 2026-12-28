import { describe, expect, it } from 'bun:test';
import { contentCode } from '../domain/note-texts.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import type { FilesError } from './ports/files.ts';
import { createUnnamedCopies } from './unnamed-copies.ts';
import type { UnnamedCopies } from './unnamed-copies.ts';

const LIST = 'kb/.unnamed-copies.jsonl';
const A = 'kb/_archive/2026-09-09/a.md';
const B = 'kb/_archive/2026-09-09/b.md';
const C = 'kb/_archive/2026-09-09/c.csv';
const NONE = { changed: [], unknown: [], again: [] };

const over = (files: FilesFake, refuses = false): { readonly copies: UnnamedCopies; readonly logger: LoggerFake } => {
  const logger = createLoggerFake();
  const on = (path: string, change: () => void): Result<void, FilesError> => {
    if (refuses) return err({ kind: 'write-failed', path, message: 'EPERM' });
    change();
    return ok(undefined);
  };
  const copies = createUnnamedCopies({
    files,
    append: async (path, text) => on(path, () => files.written.set(path, `${files.written.get(path) ?? ''}${text}`)),
    remove: async (path) => on(path, () => files.written.delete(path)),
    logger,
    kbRoot: 'kb',
  });
  return { copies, logger };
};

const withCopies = (): FilesFake => createFilesFake({ texts: { [A]: 'a', [B]: 'b', [C]: 'c' } });

describe('the copies that a run did not name', () => {
  it('are given to the next run by their cause, while they are there, and not to the run that made them', async () => {
    const files = withCopies();
    const { copies } = over(files);
    await copies.add(A, 'changed');
    await copies.add(B, 'unknown');
    await copies.add(C, 'again');
    await copies.add('kb/_archive/2026-09-09/gone.md', 'changed');
    expect(await copies.left()).toEqual(NONE);

    expect(await over(files).copies.left()).toEqual({ changed: [A], unknown: [B], again: [C] });
  });

  it('are out of the list when a run has named them, but for those of a source that had to stop in it', async () => {
    const files = withCopies();
    await over(files).copies.add(C, 'changed');
    const { copies } = over(files);
    await copies.add(A, 'changed');
    copies.sourceDone(true);
    await copies.add(B, 'unknown');
    copies.sourceDone(false);
    copies.sourceDone(false);
    await copies.named();

    expect(await over(files).copies.left()).toEqual({ ...NONE, unknown: [B] });
    await over(files).copies.named();
    expect(files.written.has(LIST)).toBe(false);
  });

  it('stay in the list, each on a line of its own, when a source had to stop after two of them', async () => {
    const files = withCopies();
    const { copies } = over(files);
    await copies.add(A, 'changed');
    copies.sourceDone(true);
    await copies.add(B, 'unknown');
    await copies.add(C, 'again');
    copies.sourceDone(false);
    await copies.named();

    expect(await over(files).copies.left()).toEqual({ ...NONE, unknown: [B], again: [C] });
  });

  it('stop nothing when the disk refuses the list, and the log says it', async () => {
    const files = withCopies();
    await over(files).copies.add(A, 'changed');
    const { copies, logger } = over(files, true);
    await copies.add(B, 'changed');
    await copies.named();

    const said = logger.calls.map(({ level, event, meta }) => [level, event, meta]);
    expect(said).toEqual([1, 2].map(() => ['warn', 'unnamed-copies.unsaved', { path: LIST, cause: 'write-failed' }]));
    expect(await copies.left()).toEqual({ ...NONE, changed: [A] });
  });

  it('are none without a list, and then nothing is deleted', async () => {
    const { copies, logger } = over(createFilesFake(), true);
    await copies.named();

    expect([await copies.left(), logger.calls.length]).toEqual([NONE, 0]);
  });

  it('say which of their notes still hold the same text or the same bytes, for those of the runs before', async () => {
    const files = withCopies();
    const bytes = new Uint8Array([0, 200, 1]);
    const before = over(files).copies;
    for (const [note, held] of [
      ['kb/Mailbox/a.md', 'Ask Ben'],
      ['kb/Mailbox/b.md', 'Ask Jane'],
      ['kb/Mailbox/c.csv', bytes],
      ['kb/Mailbox/gone.md', 'Ask Ann'],
    ] as const)
      await before.add(`kb/_archive/2026-09-09/${note.slice(3)}`, 'changed', { note, held });
    await before.add(A, 'again');
    files.written.set('kb/Mailbox/a.md', 'Ask Ben');
    files.written.set('kb/Mailbox/b.md', 'New');
    files.binary.set('kb/Mailbox/c.csv', bytes);
    files.written.set('kb/Mailbox/d.md', 'Ask Ann');
    const { copies } = over(files);
    await copies.add(B, 'changed', { note: 'kb/Mailbox/d.md', held: 'Ask Ann' });

    expect(await copies.stillHeld()).toEqual([
      { note: 'kb/Mailbox/a.md', code: contentCode('Ask Ben') },
      { note: 'kb/Mailbox/c.csv', code: contentCode(bytes) },
    ]);
  });

  it('are out of the list when the screen alone has named them, but for those of the runs before', async () => {
    const files = withCopies();
    await over(files).copies.add(A, 'changed');
    const { copies } = over(files);
    await copies.add(B, 'unknown');
    await copies.shown();

    expect(await over(files).copies.left()).toEqual({ ...NONE, changed: [A] });
  });
});
