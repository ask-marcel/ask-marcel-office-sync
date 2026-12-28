import { NEW_NOTES_FILE, asCompared, isBesideOneOf, isWaitingStill, namesInRecord, newNoteLine, parseNewNotes, sourceFolderOf } from '../domain/new-notes.ts';
import type { LeftNotes, NewNote } from '../domain/new-notes.ts';
import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import type { Result } from '../domain/result.ts';
import type { Files, FilesError, RemoveFile } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { SetAside } from './put-aside.ts';
import { STATE_FILE_NAME } from './state-file.ts';
import type { SourceRun } from './sync-site.ts';

export type LeftNotesDeps = {
  // The disk itself, and the records of the sources with their paths in the folder of this run.
  readonly disk: Pick<Files, 'readText' | 'readBytes' | 'writeText' | 'exists'>;
  readonly records: Pick<Files, 'readText'>;
  readonly remove: RemoveFile;
  // Moves files under the archive.
  readonly setAside: (paths: ReadonlyArray<string>) => Promise<SetAside>;
  // This text is the tool's own, so its copy under the archive is one too.
  readonly isOwn: (path: string, content: Content) => Promise<void>;
  readonly today: () => string;
  readonly logger: Pick<Logger, 'warn'>;
  readonly kbRoot: string;
};

// What the run of one source asked the disk for, and the folders whose record it saved.
export type Seen = { readonly touched: Set<string>; readonly folders: Set<string> };

// Whether Microsoft and the disk gave everything of the source. What one of them refused can come back to its place in a later run.
const isWhole = ({ summary, notes, refusedParts, unlisted }: SourceRun): boolean =>
  summary.failed === 0 && summary.queued === 0 && notes.failed.length === 0 && notes.givenUp.length === 0 && refusedParts === undefined && unlisted === undefined;

type Judged = { readonly keeps: ReadonlyArray<NewNote>; readonly unnamed: ReadonlyArray<NewNote>; readonly names: ReadonlySet<string> };

type Left = { readonly path: string; readonly content: Content };

// `covers`: whether the run read the part of the source that the file is in.
export type SettleLeft = (now: Seen, run: SourceRun, covers: (path: string) => boolean) => Promise<LeftNotes>;

// Looks after a source at the lines that the list has for it: which of the files that a run was about to make have no item now.
export const createLeftNotes = ({ disk, records, remove, setAside, isOwn, today, logger, kbRoot }: LeftNotesDeps): SettleLeft => {
  const list = `${kbRoot}/${NEW_NOTES_FILE}`;
  const inKb = (path: string): string => path.slice(kbRoot.length + 1);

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

  return async (now, run, covers) => {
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
};
