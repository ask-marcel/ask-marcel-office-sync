import { NEW_NOTES_FILE, asCompared, isNewNotePath, leftNotesLine, newNoteLine, parseNewNotes } from '../domain/new-notes.ts';
import type { LeftNotes } from '../domain/new-notes.ts';
import { isAsidePath, movedAsideLine } from '../domain/moved-aside.ts';
import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import type { SourceKind } from '../domain/sync-state.ts';
import { createLeftNotes } from './left-notes.ts';
import type { LeftNotesDeps, Seen } from './left-notes.ts';
import type { AppendText, Files, FilesError } from './ports/files.ts';
import type { StepError } from './ports/step-error.ts';
import { STATE_FILE_NAME } from './state-file.ts';
import type { SourceRun } from './sync-site.ts';
import { writeThen } from './write-then.ts';

export type NewNotesDeps = LeftNotesDeps & {
  // Ends only when the line is safely on the disk.
  readonly append: AppendText;
  // Whether the text that is about to be written can hold words of a person.
  readonly canHoldWords: (path: string) => boolean;
};

type Sync<I> = (input: I) => Promise<Result<SourceRun, StepError>>;

export type NewNotes = {
  // Right over the disk: writes a line before each new file of an item.
  readonly under: (files: Files) => Files;
  // Over all other layers: sees what a sync asks for, also when nothing had to be written.
  readonly over: (files: Files) => Files;
  // The sync of one source, and then a look at what earlier runs left in it.
  readonly after: <I extends { readonly dryRun: boolean }>(of: Whose<I>, sync: Sync<I>) => Sync<I>;
};

// `idOf`: which source of the kind, when there can be more than one. `covers`: whether this run read the part of the source that the
// file is in.
export type Whose<I> = { readonly kind: SourceKind; readonly idOf?: (input: I) => string; readonly covers?: (input: I, path: string) => boolean };

export const createNewNotes = (deps: NewNotesDeps): NewNotes => {
  const { disk, append, canHoldWords, today, logger, kbRoot } = deps;
  const settle = createLeftNotes(deps);
  const list = `${kbRoot}/${NEW_NOTES_FILE}`;
  const inKb = (path: string): string => path.slice(kbRoot.length + 1);
  // While a source runs. A `get`, which has no record at all, writes no line.
  let seen: Seen | undefined;
  // The files with a line of this source, or of a run before.
  let listed = new Set<string>();
  let waiting: string[] = [];
  let next: Promise<Result<void, FilesError>> | undefined;
  let last: Promise<unknown> = Promise.resolve();

  // One append at a time. The lines that come meanwhile go together with the next one.
  const put = async (line: string): Promise<Result<void, FilesError>> => {
    waiting.push(line);
    next ??= last.then(async () => {
      const text = waiting.join('');
      waiting = [];
      next = undefined;
      return append(list, text);
    });
    last = next;
    return next;
  };

  // A line that the disk refuses stops no note: that one is only not looked for when it is left behind.
  const expect = async (path: string, content: Content): Promise<void> => {
    if (seen === undefined || !isNewNotePath(inKb(path)) || canHoldWords(path)) return;
    if (!listed.has(path)) {
      const there = await disk.exists(path);
      if (there.ok && there.value) return;
    }
    const written = await put(newNoteLine({ path: inKb(path), code: contentCode(content), day: today(), source: seen.source }));
    if (written.ok) listed.add(path);
    else logger.warn('new-notes.unsaved', { cause: written.error.kind });
  };

  // The line comes first: a move with no line looks like a file that somebody deleted.
  const expectMove = async (from: string, to: string): Promise<void> => {
    if (seen === undefined || !isNewNotePath(inKb(from)) || !isAsidePath(inKb(to))) return;
    seen.moved.add(inKb(to));
    const written = await put(movedAsideLine({ path: inKb(from), aside: inKb(to), day: today(), source: seen.source }));
    if (!written.ok) logger.warn('new-notes.unsaved', { cause: written.error.kind });
  };

  const touch = (path: string): void => {
    if (seen === undefined) return;
    seen.touched.add(asCompared(inKb(path)));
    if (path.endsWith(`/${STATE_FILE_NAME}`)) seen.folders.add(inKb(path).slice(0, -STATE_FILE_NAME.length - 1));
  };

  const start = async (source: string): Promise<Seen> => {
    const text = await disk.readText(list);
    listed = new Set((text.ok ? parseNewNotes(text.value) : []).map(({ path }) => `${kbRoot}/${path}`));
    return { source, moved: new Set(), touched: new Set(), folders: new Set() };
  };

  const withLeft = (run: SourceRun, left: LeftNotes): SourceRun => {
    const line = leftNotesLine(kbRoot, left);
    return line === undefined ? run : { ...run, remark: run.remark === undefined ? line : `${run.remark}\n${line}` };
  };

  return {
    under: (files) => ({
      ...files,
      // The line and the hidden file of the note go to the disk at the same time: one after the other took 7 % of a first copy.
      writeText: async (path, content) => writeThen(files, path, content, expect(path, content)),
      writeBytes: async (path, bytes) => writeThen(files, path, bytes, expect(path, bytes)),
      move: async (from, to) => {
        await expectMove(from, to);
        return files.move(from, to);
      },
    }),
    over: (files) => ({
      ...files,
      writeText: async (path, content) => {
        const written = await files.writeText(path, content);
        if (written.ok) touch(path);
        return written;
      },
      writeBytes: async (path, bytes) => {
        const written = await files.writeBytes(path, bytes);
        if (written.ok) touch(path);
        return written;
      },
      move: async (from, to) => {
        const moved = await files.move(from, to);
        if (moved.ok) touch(to);
        return moved;
      },
    }),
    after:
      ({ kind, idOf, covers = () => true }, sync) =>
      async (input) => {
        if (input.dryRun) return sync(input);
        const now = await start(idOf === undefined ? kind : `${kind}:${idOf(input)}`);
        seen = now;
        const done = await sync(input);
        seen = undefined;
        // Every line of this run is in the list now.
        await last;
        return done.ok ? ok(withLeft(done.value, await settle(now, done.value, (path) => covers(input, path)))) : done;
      },
  };
};
