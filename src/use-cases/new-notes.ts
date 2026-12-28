import {
  NEW_NOTES_FILE,
  asCompared,
  isBesideOneOf,
  isNewNotePath,
  isWaitingStill,
  leftNotesLine,
  namesInRecord,
  newNoteLine,
  parseNewNotes,
  sourceFolderOf,
} from '../domain/new-notes.ts';
import type { LeftNotes, NewNote } from '../domain/new-notes.ts';
import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import type { AppendText, Files, FilesError, RemoveFile } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { StepError } from './ports/step-error.ts';
import type { SetAside } from './put-aside.ts';
import { STATE_FILE_NAME } from './state-file.ts';
import type { SourceRun } from './sync-site.ts';
import { writeThen } from './write-then.ts';

export type NewNotesDeps = {
  // The disk itself, and the records of the sources with their paths in the folder of this run.
  readonly disk: Pick<Files, 'readText' | 'readBytes' | 'writeText' | 'exists'>;
  readonly records: Pick<Files, 'readText'>;
  // Ends only when the line is safely on the disk.
  readonly append: AppendText;
  readonly remove: RemoveFile;
  // Moves files under the archive.
  readonly setAside: (paths: ReadonlyArray<string>) => Promise<SetAside>;
  // Whether the text that is about to be written can hold words of a person.
  readonly canHoldWords: (path: string) => boolean;
  // This text is the tool's own, so its copy under the archive is one too.
  readonly isOwn: (path: string, content: Content) => Promise<void>;
  readonly today: () => string;
  readonly logger: Pick<Logger, 'warn'>;
  readonly kbRoot: string;
};

type Sync<I> = (input: I) => Promise<Result<SourceRun, StepError>>;

export type NewNotes = {
  // Right over the disk: writes a line before each new file of an item.
  readonly under: (files: Files) => Files;
  // Over all other layers: sees what a sync asks for, also when nothing had to be written.
  readonly over: (files: Files) => Files;
  // The sync of one source, and then a look at what earlier runs left in it. `covers`: whether this run read the part of the
  // source that the file is in.
  readonly after: <I extends { readonly dryRun: boolean }>(sync: Sync<I>, covers?: (input: I, path: string) => boolean) => Sync<I>;
};

type Seen = { readonly touched: Set<string>; readonly folders: Set<string> };

// Whether Microsoft and the disk gave everything of the source. What one of them refused can come back to its place in a later run.
const isWhole = ({ summary, notes, refusedParts, unlisted }: SourceRun): boolean =>
  summary.failed === 0 && summary.queued === 0 && notes.failed.length === 0 && notes.givenUp.length === 0 && refusedParts === undefined && unlisted === undefined;

type Judged = { readonly keeps: ReadonlyArray<NewNote>; readonly unnamed: ReadonlyArray<NewNote>; readonly names: ReadonlySet<string> };

type Left = { readonly path: string; readonly content: Content };

export const createNewNotes = ({ disk, records, append, remove, setAside, canHoldWords, isOwn, today, logger, kbRoot }: NewNotesDeps): NewNotes => {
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
    const written = await put(newNoteLine({ path: inKb(path), code: contentCode(content), day: today() }));
    if (written.ok) listed.add(path);
    else logger.warn('new-notes.unsaved', { cause: written.error.kind });
  };

  const touch = (path: string): void => {
    if (seen === undefined) return;
    seen.touched.add(asCompared(inKb(path)));
    if (path.endsWith(`/${STATE_FILE_NAME}`)) seen.folders.add(inKb(path).slice(0, -STATE_FILE_NAME.length - 1));
  };

  // The lines that say something still, and the files that no record names.
  const judge = async (lines: ReadonlyArray<NewNote>, folder: string, { touched }: Seen, whole: boolean): Promise<Judged> => {
    const open = lines.filter(({ path }) => !(whole && touched.has(asCompared(path))));
    if (open.length === 0) return { keeps: [], unnamed: [], names: new Set() };
    const record = await records.readText(`${kbRoot}/${folder}/${STATE_FILE_NAME}`);
    if (!record.ok) return { keeps: open, unnamed: [], names: new Set() };
    const names = namesInRecord(record.value, kbRoot, folder);
    const unnamed = open.filter(({ path }) => !names.has(asCompared(path)));
    return whole ? { keeps: [], unnamed, names } : { keeps: unnamed, unnamed: [], names };
  };

  // What is at this place now: nothing, or something that the disk does not give.
  const contentAt = async (path: string): Promise<Result<Content, FilesError>> => (path.endsWith('.md') ? disk.readText(`${kbRoot}/${path}`) : disk.readBytes(`${kbRoot}/${path}`));

  type Sorted = { readonly own: ReadonlyArray<Left>; readonly changed: ReadonlyArray<string>; readonly unread: ReadonlySet<string> };

  const sorted = async (lines: ReadonlyArray<NewNote>): Promise<Sorted> => {
    const own: Left[] = [];
    const changed: string[] = [];
    const unread = new Set<string>();
    for (const path of new Set(lines.map((line) => line.path))) {
      const held = await contentAt(path);
      if (!held.ok && held.error.kind !== 'not-found') unread.add(path);
      if (!held.ok) continue;
      const code = contentCode(held.value);
      if (lines.some((line) => line.path === path && line.code === code)) own.push({ path, content: held.value });
      else changed.push(path);
    }
    return { own, changed, unread };
  };

  type Settled = LeftNotes & { readonly keeps: ReadonlyArray<NewNote> };

  // A file beside a note that stays, stays with it.
  const moveLeft = async ({ keeps, unnamed, names }: Judged): Promise<Settled> => {
    const { own, changed, unread } = await sorted(unnamed);
    const stays = new Set([...changed, ...unread].map(asCompared));
    const going = own.filter(({ path }) => !isBesideOneOf(path, names) && !isBesideOneOf(path, stays));
    for (const { path, content } of going) await isOwn(`${kbRoot}/${path}`, content);
    const aside = await setAside(going.map(({ path }) => `${kbRoot}/${path}`));
    const missed = new Set(aside.failed.map(({ path }) => inKb(path)));
    return {
      moved: aside.moved.map(({ from }) => inKb(from)),
      stayed: changed,
      keeps: [...keeps, ...unnamed.filter(({ path }) => unread.has(path) || missed.has(path))],
    };
  };

  const save = async (lines: ReadonlyArray<NewNote>): Promise<void> => {
    const saved = lines.length === 0 ? await remove(list) : await disk.writeText(list, lines.map(newNoteLine).join(''));
    if (!saved.ok) logger.warn('new-notes.unsaved', { cause: saved.error.kind });
  };

  const settle = async (now: Seen, run: SourceRun, covers: (path: string) => boolean): Promise<LeftNotes> => {
    await last;
    const text = await disk.readText(list);
    if (!text.ok) return { moved: [], stayed: [] };
    const lines = parseNewNotes(text.value).filter((line) => isWaitingStill(line, today()));
    const isOf = (folder: string, { path }: NewNote): boolean => sourceFolderOf(path) === folder && covers(path);
    const left: Settled[] = [];
    for (const folder of now.folders) {
      const own = lines.filter((line) => isOf(folder, line));
      if (own.length > 0) left.push(await moveLeft(await judge(own, folder, now, isWhole(run))));
    }
    const others = lines.filter((line) => ![...now.folders].some((folder) => isOf(folder, line)));
    const keeps = [...others, ...left.flatMap((one) => one.keeps)];
    const next = keeps.map(newNoteLine).join('');
    if (next !== text.value) await save(keeps);
    return { moved: left.flatMap(({ moved }) => moved), stayed: left.flatMap(({ stayed }) => stayed) };
  };

  const start = async (): Promise<Seen> => {
    const text = await disk.readText(list);
    // A line that was cut has no end, and the next one would go on in it.
    waiting = text.ok && text.value !== '' && !text.value.endsWith('\n') ? ['\n'] : [];
    listed = new Set((text.ok ? parseNewNotes(text.value) : []).map(({ path }) => `${kbRoot}/${path}`));
    return { touched: new Set(), folders: new Set() };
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
      (sync, covers = () => true) =>
      async (input) => {
        if (input.dryRun) return sync(input);
        const now = await start();
        seen = now;
        const done = await sync(input);
        seen = undefined;
        return done.ok ? ok(withLeft(done.value, await settle(now, done.value, (path) => covers(input, path)))) : done;
      },
  };
};
