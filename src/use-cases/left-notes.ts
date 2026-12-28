import { NEW_NOTES_FILE, asCompared, asSpelled, isBesideOneOf, isWaitingStill, namesInRecord, newNoteLine, parseNewNotes, sourceFolderOf } from '../domain/new-notes.ts';
import type { LeftNotes, NewNote } from '../domain/new-notes.ts';
import { movedAsideLine, parseMovedAside } from '../domain/moved-aside.ts';
import type { MovedAside } from '../domain/moved-aside.ts';
import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import type { Result } from '../domain/result.ts';
import { createBringBack } from './bring-back.ts';
import type { BroughtBack } from './bring-back.ts';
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
  readonly move: Files['move'];
  readonly setAside: (paths: ReadonlyArray<string>) => Promise<SetAside>;
  // This text is the tool's own, so its copy under the archive is one too.
  readonly isOwn: (path: string, content: Content) => Promise<void>;
  readonly today: () => string;
  readonly logger: Pick<Logger, 'warn'>;
  readonly kbRoot: string;
};

// The source of a run, what it asked the disk for, and the folders whose record it saved. `moved`: where this run put its
// old files.
export type Seen = { readonly source: string; readonly moved: Set<string>; readonly touched: Set<string>; readonly folders: Set<string> };

// Whether Microsoft and the disk gave everything of the source: only when the source says so itself, and nothing that it tells says
// otherwise. What one of them refused can come back to its place in a later run.
const isWhole = ({ isComplete, summary, notes, refusedParts, unlisted }: SourceRun): boolean =>
  isComplete === true &&
  summary.failed === 0 &&
  summary.queued === 0 &&
  notes.failed.length === 0 &&
  notes.givenUp.length === 0 &&
  refusedParts === undefined &&
  unlisted === undefined;

type Judged = { readonly keeps: ReadonlyArray<NewNote>; readonly unnamed: ReadonlyArray<NewNote>; readonly names: ReadonlySet<string> };

type Left = { readonly path: string; readonly content: Content };

// `covers`: whether the run read the part of the source that the file is in.
export type SettleLeft = (now: Seen, run: SourceRun, covers: (path: string) => boolean) => Promise<LeftNotes>;

// Looks after a source at the lines that the list has for it: which of the files that a run was about to make have no item now.
export const createLeftNotes = ({ disk, records, remove, move, setAside, isOwn, today, logger, kbRoot }: LeftNotesDeps): SettleLeft => {
  const list = `${kbRoot}/${NEW_NOTES_FILE}`;
  const inKb = (path: string): string => path.slice(kbRoot.length + 1);

  // The names in the records of these folders. The one of a source with another name now has no record, or another source has it.
  const namesIn = async (folders: ReadonlySet<string>, saved: ReadonlySet<string>, form = asCompared): Promise<ReadonlySet<string> | undefined> => {
    const names = new Set<string>();
    for (const folder of folders) {
      const record = await records.readText(`${kbRoot}/${folder}/${STATE_FILE_NAME}`);
      if (!record.ok && (saved.has(folder) || record.error.kind !== 'not-found')) return undefined;
      if (record.ok) for (const name of namesInRecord(record.value, kbRoot, folder, form)) names.add(name);
    }
    return names;
  };

  // The lines that say something still, and the files that no record names.
  const judge = async (lines: ReadonlyArray<NewNote>, { touched, folders }: Seen, whole: boolean): Promise<Judged> => {
    const open = lines.filter(({ path }) => !(whole && touched.has(asCompared(path))));
    if (open.length === 0) return { keeps: [], unnamed: [], names: new Set() };
    const names = await namesIn(new Set([...folders, ...open.map(({ path }) => sourceFolderOf(path))]), folders);
    if (names === undefined) return { keeps: open, unnamed: [], names: new Set() };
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

  type Settled = Omit<LeftNotes, 'back'> & { readonly keeps: ReadonlyArray<NewNote> };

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

  const save = async (next: string): Promise<void> => {
    const saved = next === '' ? await remove(list) : await disk.writeText(list, next);
    if (!saved.ok) logger.warn('new-notes.unsaved', { cause: saved.error.kind });
  };

  // Whether one of these lines tells of the text that is at this place under the archive now.
  const isTextOf = async ({ path, aside }: MovedAside, lines: ReadonlyArray<NewNote>): Promise<boolean> => {
    const held = await contentAt(aside);
    return held.ok && lines.some((line) => line.path === path && line.code === contentCode(held.value));
  };

  // The moves of this source are looked at also when it was not read completely: its record and the disk say all of it. A line that is
  // not of this run is of one that was stopped in this source: a run that comes to here takes its own lines out.
  const settleMoves = async (text: string, { source, folders, moved }: Seen): Promise<BroughtBack> => {
    const moves = parseMovedAside(text).filter((line) => isWaitingStill(line, today()) && !moved.has(line.aside));
    const lines = parseNewNotes(text);
    const bringBack = createBringBack({ disk, move, namesIn: async (of, saved) => namesIn(of, saved, asSpelled), isOfStop: async (one) => isTextOf(one, lines), kbRoot });
    const { back, waits } = await bringBack(
      moves.filter((line) => line.source === source),
      folders
    );
    return { back, waits: [...moves.filter((line) => line.source !== source), ...waits] };
  };

  return async (now, run, covers) => {
    const text = await disk.readText(list);
    if (!text.ok) return { moved: [], stayed: [], back: [] };
    const { back, waits } = await settleMoves(text.value, now);
    // While a file of the source is not back in its place, a left note can be all that its item has.
    const isSure = isWhole(run) && !waits.some((line) => line.source === now.source);
    const lines = parseNewNotes(text.value).filter((line) => isWaitingStill(line, today()));
    // Another source made a file at this place too: then it is the one to say whose it is.
    const isTaken = ({ path }: NewNote): boolean => lines.some((line) => line.path === path && line.source !== now.source);
    const isMine = (line: NewNote): boolean => now.folders.size > 0 && line.source === now.source && covers(line.path);
    const own = lines.filter((line) => isMine(line) && !isTaken(line));
    const left = await moveLeft(await judge(own, now, isSure));
    const keeps = [...lines.filter((line) => !isMine(line)), ...left.keeps];
    const next = [...keeps.map(newNoteLine), ...waits.map(movedAsideLine)].join('');
    if (next !== text.value) await save(next);
    return { moved: left.moved, stayed: left.stayed, back };
  };
};
