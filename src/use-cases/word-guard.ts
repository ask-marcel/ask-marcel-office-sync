import { isDrawnPage } from '../domain/drawn-pages.ts';
import { KEPT_MOVES_FILE } from '../domain/kept-moves.ts';
import { NEW_NOTES_FILE } from '../domain/new-notes.ts';
import { NOTE_TEXTS_FILE, contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import type { Result } from '../domain/result.ts';
import { ok } from '../domain/result.ts';
import { UNNAMED_COPIES_FILE } from '../domain/unnamed-copies.ts';
import type { NoteTexts } from './note-texts.ts';
import type { OldCopies } from './old-copies.ts';
import type { FilesError } from './ports/files.ts';
import type { UnnamedCopies } from './unnamed-copies.ts';

// What each write does for the words of a person: a note whose text is not the last one of this tool is copied under the
// archive before another text takes its place.
export type WordGuard = {
  // A run read this note, so its next text can hold parts of it.
  readonly saw: (path: string, text: string) => Promise<void>;
  readonly carry: (to: string, from: ReadonlyArray<string>) => void;
  // Whether a write of this file goes through the gate: a note, or another file that came from Microsoft 365, such as a Word
  // file, a table, a PDF or a picture. A person can change each of them in the copy.
  readonly guards: (path: string) => boolean;
  readonly guardsFile: (path: string) => boolean;
  // Says before a write that its text has words of a person in it, taken from the old note. No record names it then.
  readonly holdsWords: (path: string) => void;
  // Whether the next text of this note can hold words of a person.
  readonly canHoldWords: (path: string) => boolean;
  // Lets another text take the place of `held`, the note as it is on the disk now, in two cases and no other: it is the last
  // text of this tool, or an equal copy is under the archive and stays there.
  // Without one, it makes that copy. An error when none could be made: the note must stay.
  readonly keep: (path: string, held: Content) => Promise<Result<void, FilesError>>;
  // This text is in the note now, as the tool made it, or the write came to nothing.
  readonly wrote: (path: string, written: Content | undefined) => Promise<void>;
  // Whether a run that ended named the copy of this text already, since the disk did not let the note go then.
  readonly isTold: (path: string, held: Content) => Promise<boolean>;
  // The source ended, so the record of the run names the copies of the texts that the disk did not let go.
  readonly told: () => void;
  // `held`: the note, when it can be read. One that goes to the archive makes room for its next version, so it counts as a copy
  // when somebody may have written in it, until it comes back.
  readonly moved: (from: string, to: string, held?: string) => Promise<void>;
  // The same for a note that a run moved there before it was killed.
  readonly wentAside: (from: string, to: string, held: string) => Promise<void>;
  readonly kept: () => KeptCopies;
  // What came of the write of a note. The syncs name each item that they could not write, but a page that the tool draws
  // from the others only here.
  readonly ended: (path: string, written: Result<void, FilesError>) => void;
  readonly refusedPages: () => ReadonlyArray<RefusedPage>;
  // Starts a source with nothing left of the one before.
  readonly restart: () => void;
};

// `path` starts in the folder of the knowledge base.
export type RefusedPage = { readonly path: string; readonly reason: string };

// The copies since the last start. `changed`: the note was not as the record of its text says. `unknown`: no record says it.
export type KeptCopies = {
  readonly changed: ReadonlyArray<string>;
  readonly unknown: ReadonlyArray<string>;
};

export type WordGuardDeps = {
  readonly texts: NoteTexts;
  readonly copyOf: OldCopies;
  // Writes each copy down until a run that ends has named it.
  readonly unnamed?: Pick<UnnamedCopies, 'add'>;
  readonly kbRoot: string;
};

// The report of a source holds all that it held before, and each run only adds to it. A task or a page can have that title
// too, in another place.
const REPORT = '_sync-report.md';

const isGuarded = (kbRoot: string, path: string): boolean => {
  if (!path.endsWith('.md') || !path.startsWith(`${kbRoot}/`)) return false;
  const inKb = path.slice(kbRoot.length + 1);
  return !inKb.startsWith('_archive/') && !(inKb.endsWith(`/${REPORT}`) && isDrawnPage(inKb));
};

// The records of this tool itself. Any other name can come from Microsoft 365, also one that starts with a dot.
const OWN_FILES: ReadonlySet<string> = new Set([
  '.sync-state.json',
  '.sync-cursor.json',
  '.sync-settings.json',
  '.sync-aside.json',
  '.sync.lock',
  '.chosen-sources.json',
  NOTE_TEXTS_FILE,
  KEPT_MOVES_FILE,
  UNNAMED_COPIES_FILE,
  NEW_NOTES_FILE,
]);

const isFileGuarded = (kbRoot: string, path: string): boolean =>
  !path.endsWith('.md') && path.startsWith(`${kbRoot}/`) && !path.startsWith(`${kbRoot}/_archive/`) && !OWN_FILES.has(path.slice(path.lastIndexOf('/') + 1));

export const createWordGuard = ({ texts, copyOf, unnamed, kbRoot }: WordGuardDeps): WordGuard => {
  // The notes that this run read and that can hold the words of a person. A text made of one can hold them too, so it is
  // never recorded as one of the tool alone.
  const doubted = new Set<string>();
  // Of these, the ones whose next text holds words of another note.
  const mixed = new Set<string>();
  // The notes whose next text has lines of a person below it.
  const added = new Set<string>();
  // Such a text, since this run wrote it: the old note with these lines is in a copy. It is not saved, so after a run that was
  // killed the next one copies the note again.
  const ofRun = new Map<string, string>();
  // What each write that is on its way would write over.
  const under = new Map<string, Content>();
  const heldBack = new Map<string, Content>();
  const changed: string[] = [];
  const unknown: string[] = [];
  const refused = new Map<string, string>();
  // The notes that went to the archive and of which no record tells, by the path that they left. One counts only when a new text
  // comes to that path: else its item is gone at the source, and nothing took its place.
  const leftFor = new Map<string, string>();
  const made = async (copy: string, isChanged: boolean, of?: { readonly note: string; readonly held: Content }): Promise<void> => {
    (isChanged ? changed : unknown).push(copy);
    await unnamed?.add(copy, isChanged ? 'changed' : 'unknown', of);
  };
  // A copy that is there and that a run named before is not named again.
  const keepOne = async (path: string, held: Content): Promise<Result<void, FilesError>> => {
    const last = ofRun.get(path);
    const whose = await texts.whose(path, held);
    if (whose === 'own' || last === contentCode(held)) return ok(undefined);
    const copied = await copyOf(path, held);
    if (!copied.ok) return copied;
    const { copy, isNew } = copied.value;
    await texts.copied(path, copy);
    if (isNew || !(await texts.isTold(path, held))) await made(copy, whose === 'changed' || last !== undefined, { note: path, held });
    return ok(undefined);
  };
  const isInArchive = (path: string): boolean => path.startsWith(`${kbRoot}/_archive/`);
  const wentAside = async (from: string, to: string, held: string): Promise<void> => {
    if (!isGuarded(kbRoot, from) || !isInArchive(to)) return;
    const last = ofRun.get(from);
    const whose = await texts.whose(from, held);
    if (whose === 'own' || last === contentCode(held)) return;
    if (whose === 'changed' || last !== undefined) await made(to, true);
    else leftFor.set(from, to);
  };
  const cameBack = (copy: string): void => {
    for (const copies of [changed, unknown]) if (copies.includes(copy)) copies.splice(copies.indexOf(copy), 1);
    for (const [from, to] of leftFor) if (to === copy) leftFor.delete(from);
  };
  const isOurs = (path: string, content: Content): boolean => (typeof content === 'string' ? isGuarded(kbRoot, path) : isFileGuarded(kbRoot, path));
  const carry = (to: string, from: ReadonlyArray<string>): void => {
    if (!from.some((path) => doubted.has(path))) return;
    doubted.add(to);
    mixed.add(to);
  };
  return {
    carry,
    guards: (path) => isGuarded(kbRoot, path),
    guardsFile: (path) => isFileGuarded(kbRoot, path),
    holdsWords: (path) => {
      added.add(path);
    },
    canHoldWords: (path) => doubted.has(path) || added.has(path),
    saw: async (path, text) => {
      if (!isGuarded(kbRoot, path)) return;
      if ((await texts.whose(path, text)) !== 'own') doubted.add(path);
      else if (!mixed.has(path)) doubted.delete(path);
    },
    keep: async (path, held) => {
      if (!isOurs(path, held)) return ok(undefined);
      const kept = await keepOne(path, held);
      if (kept.ok) under.set(path, held);
      return kept;
    },
    wrote: async (path, written) => {
      const hasAdded = added.delete(path);
      const held = under.get(path);
      under.delete(path);
      if (written === undefined && held !== undefined) heldBack.set(path, held);
      if (written === undefined || !isOurs(path, written)) return;
      const aside = leftFor.get(path);
      if (aside !== undefined) await made(aside, false);
      leftFor.delete(path);
      const isDoubted = doubted.has(path);
      mixed.delete(path);
      ofRun.delete(path);
      if (isDoubted) return;
      if (hasAdded) ofRun.set(path, contentCode(written));
      else await texts.wrote(path, written);
    },
    isTold: texts.isTold,
    told: () => {
      for (const [path, held] of heldBack) texts.tell(path, held);
    },
    wentAside,
    moved: async (from, to, held) => {
      if (held !== undefined) await wentAside(from, to, held);
      if (isInArchive(from)) cameBack(from);
      carry(to, [from]);
      await texts.moved(from, to);
    },
    kept: () => ({ changed: [...changed], unknown: [...unknown] }),
    ended: (path, written) => {
      const page = path.slice(kbRoot.length + 1);
      if (written.ok) refused.delete(page);
      else if ((isDrawnPage(page) && isGuarded(kbRoot, path)) || page === REPORT) refused.set(page, written.error.message);
    },
    refusedPages: () => [...refused].map(([path, reason]) => ({ path, reason: `this page stays as it was, and the next run draws it again: ${reason}` })),
    restart: () => {
      refused.clear();
      heldBack.clear();
      leftFor.clear();
      changed.length = 0;
      unknown.length = 0;
    },
  };
};
