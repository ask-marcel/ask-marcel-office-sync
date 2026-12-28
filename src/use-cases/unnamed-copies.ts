import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import { UNNAMED_COPIES_FILE, parseUnnamedCopies, unnamedCopyLine } from '../domain/unnamed-copies.ts';
import type { CopiedNote, CopyCause, UnnamedCopy } from '../domain/unnamed-copies.ts';
import type { AppendText, Files, RemoveFile } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';

// By their cause, with the folder of the knowledge base before each.
export type CopiesByCause = Readonly<Record<CopyCause, ReadonlyArray<string>>>;

export type UnnamedCopies = {
  // Before the note is written over. A list that the disk refuses stops nothing: the copy is there, and only its name can be lost.
  // `of`: the note that was copied, and what it held.
  readonly add: (copy: string, cause: CopyCause, of?: { readonly note: string; readonly held: Content }) => Promise<void>;
  // A source came to its end or had to stop. One that ended has named its copies on the screen and in its report, and those of any other wait for the next run.
  readonly sourceDone: (hasEnded: boolean) => void;
  // Those under the archive that a run before this one made and did not name.
  readonly left: () => Promise<CopiesByCause>;
  // The notes of these copies that still hold the same text, each with the folder of the knowledge base before it: a next copy of one
  // is no news.
  readonly stillHeld: () => Promise<ReadonlyArray<CopiedNote>>;
  // The screen has named the copies of this run, which has no record of its own. Those of the runs before it stay.
  readonly shown: () => Promise<void>;
  // This run has ended and named them. The copies of a source that had to stop in this run wait for the next one.
  readonly named: () => Promise<void>;
};

export type UnnamedCopiesDeps = {
  readonly files: Pick<Files, 'readText' | 'readBytes' | 'writeText' | 'exists'>;
  readonly append: AppendText;
  readonly remove: RemoveFile;
  readonly logger: Pick<Logger, 'warn'>;
  readonly kbRoot: string;
};

export const createUnnamedCopies = ({ files, append, remove, logger, kbRoot }: UnnamedCopiesDeps): UnnamedCopies => {
  const path = `${kbRoot}/${UNNAMED_COPIES_FILE}`;
  const ofSource = new Set<string>();
  const ofRun = new Set<string>();
  const waiting = new Set<string>();
  const held = async (): Promise<ReadonlyArray<UnnamedCopy>> => {
    const text = await files.readText(path);
    return parseUnnamedCopies(text.ok ? text.value : '');
  };
  const inKb = (full: string): string => full.slice(kbRoot.length + 1);
  const pathOf = ({ copy }: UnnamedCopy): string => `${kbRoot}/${copy}`;
  const isThere = async (copy: string): Promise<boolean> => {
    const there = await files.exists(copy);
    return there.ok && there.value;
  };
  const leftOpen = async (): Promise<ReadonlyArray<UnnamedCopy>> => (await held()).filter((one) => !ofRun.has(pathOf(one)));
  const keepOnly = async (isLeft: (one: UnnamedCopy) => boolean): Promise<void> => {
    const before = await held();
    const next = before.filter(isLeft);
    if (next.length === before.length) return;
    const gone = next.length === 0 ? await remove(path) : await files.writeText(path, next.map(unnamedCopyLine).join(''));
    if (!gone.ok) logger.warn('unnamed-copies.unsaved', { path, cause: gone.error.kind });
  };
  // The code of a text and that of the same bytes are not the same.
  const holds = async (note: string, code: string): Promise<boolean> => {
    const [text, bytes] = [await files.readText(note), await files.readBytes(note)];
    return [text, bytes].some((read) => read.ok && contentCode(read.value) === code);
  };
  return {
    add: async (copy, cause, of) => {
      for (const copies of [ofSource, ofRun]) copies.add(copy);
      const added = await append(path, unnamedCopyLine({ copy: inKb(copy), cause, ...(of === undefined ? {} : { of: { note: inKb(of.note), code: contentCode(of.held) } }) }));
      if (!added.ok) logger.warn('unnamed-copies.unsaved', { path, cause: added.error.kind });
    },
    sourceDone: (hasEnded) => {
      if (!hasEnded) for (const copy of ofSource) waiting.add(copy);
      ofSource.clear();
    },
    left: async () => {
      const open = await leftOpen();
      const answers = await Promise.all(open.map(async (one) => ((await isThere(pathOf(one))) ? [one] : [])));
      const of = (wanted: CopyCause): ReadonlyArray<string> => answers.flat().flatMap((one) => (one.cause === wanted ? [pathOf(one)] : []));
      return { changed: of('changed'), unknown: of('unknown'), again: of('again') };
    },
    stillHeld: async () => {
      const notes = (await leftOpen()).flatMap(({ of }) => (of === undefined ? [] : [{ note: `${kbRoot}/${of.note}`, code: of.code }]));
      const answers = await Promise.all(notes.map(async (one) => ((await holds(one.note, one.code)) ? [one] : [])));
      return answers.flat();
    },
    shown: async () => keepOnly((one) => !ofRun.has(pathOf(one))),
    named: async () => keepOnly((one) => waiting.has(pathOf(one))),
  };
};
