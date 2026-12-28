import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import { ARCHIVE_FOLDER, KEPT_FOLDER, KEPT_PAGE, archivePlaceOf, isInKept, keptFolders, keptPage, newerPlaces } from '../domain/kept-aside.ts';
import type { KeptMove } from '../domain/kept-moves.ts';
import { isLeftover } from '../domain/leftover-file.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import type { KeptMoves } from './kept-moves.ts';
import type { NoteTexts, Whose } from './note-texts.ts';
import type { Files, FilesError, RemoveFile } from './ports/files.ts';
import type { PruneDisk } from './ports/prune-disk.ts';

// What a prune has to know of a file before it deletes it. `own`: it is the last text of this tool, or the same text stays
// at another place. `gone`: there is no such file. `changed`: somebody changed it. `unknown`: no record says it, or it does not read.
// `unread`: its record was damaged or does not read, so it can have said that somebody changed the file.
export type Standing = Whose | 'gone' | 'unread';

export type OwnWords = {
  readonly kbRoot: string;
  // Forgets what it saw of the disk, since a sync before the prune can have changed it. `archived`: every file under the archive, when
  // the prune has listed them.
  readonly lookAgain: (archived?: ReadonlyArray<string>) => void;
  readonly judge: (path: string) => Promise<Standing>;
  // Lets a file go of which nobody knows, with the text that it has now, since the person asked for it. Not one that does not read.
  readonly letGo: (path: string) => Promise<boolean>;
  // The same look right before the delete. A copy that could go since its text stands at another place can still go with the same
  // text: the prune deletes that other one in the same moment only when it is of this tool.
  readonly judgeAgain: (path: string) => Promise<Standing>;
  // A dry run says which files the prune would have deleted by now, so none of them counts as the place where a text stands.
  readonly wouldGo: (paths: ReadonlyArray<string>) => void;
  // Moves these files as they are out of the way of every prune, all of them or none, and says where they are.
  readonly keepAside: (paths: ReadonlyArray<string>) => Promise<Result<ReadonlyArray<string>, FilesError>>;
  // The files that are out of the way and that no run has named, by their old and their new path.
  readonly unnamed: () => Promise<ReadonlyArray<KeptMove>>;
};

export type OwnWordsDeps = {
  // The disk itself: a move here is no change that a sync has to tell of.
  readonly files: Pick<Files, 'readText' | 'readBytes' | 'writeText' | 'move' | 'exists'>;
  readonly tree: PruneDisk['tree'];
  readonly texts: Pick<NoteTexts, 'whose' | 'removed' | 'isRead'>;
  readonly moves: Pick<KeptMoves, 'plan' | 'made'>;
  readonly kbRoot: string;
};

const NO_ROOM = 'no free place was found in the kept folders, so the file stays where it is';

export const createOwnWords = ({ files, tree, texts, moves, kbRoot }: OwnWordsDeps): OwnWords => {
  const going = new Set<string>();
  const found = new Map<string, string>();
  // The code of each file that was read, and the folders of the archive that hold each path, by the code of what is there. The archive
  // is so listed one time and each copy of it read once or twice, however many day folders there are.
  const codes = new Map<string, string>();
  const byCode = new Map<string, ReadonlyMap<string, ReadonlyArray<string>>>();
  let folders: Promise<ReadonlyMap<string, ReadonlyArray<string>>> | undefined;
  const contentAt = async (path: string): Promise<Result<Content, FilesError>> => {
    const held = path.endsWith('.md') ? await files.readText(path) : await files.readBytes(path);
    codes.set(path, held.ok ? contentCode(held.value) : '');
    return held;
  };
  const foldersIn = (paths: ReadonlyArray<string>): ReadonlyMap<string, ReadonlyArray<string>> => {
    const byPath = new Map<string, string[]>();
    for (const path of paths) {
      const [, folder = '', ...rest] = path.slice(kbRoot.length + 1).split('/');
      const inIt = rest.join('/');
      const held = byPath.get(inIt) ?? [];
      held.push(folder);
      byPath.set(inIt, held);
    }
    return byPath;
  };
  const listFolders = async (): Promise<ReadonlyMap<string, ReadonlyArray<string>>> => {
    const listed = await tree(`${kbRoot}/${ARCHIVE_FOLDER}`);
    return foldersIn(listed.ok ? listed.value.map(({ path }) => path) : []);
  };
  const codeAt = async (path: string): Promise<string> => {
    if (!codes.has(path)) await contentAt(path);
    return codes.get(path) ?? '';
  };
  const foldersOf = async (path: string): Promise<ReadonlyMap<string, ReadonlyArray<string>>> => {
    const before = byCode.get(path);
    if (before !== undefined) return before;
    folders ??= listFolders();
    const held = new Map<string, string[]>();
    for (const folder of (await folders).get(path) ?? []) {
      const code = await codeAt(`${kbRoot}/${ARCHIVE_FOLDER}/${folder}/${path}`);
      const same = held.get(code) ?? [];
      same.push(folder);
      held.set(code, same);
    }
    byCode.set(path, held);
    return held;
  };
  // The file is read again when its code is the same: it can be gone by now.
  const holdsNow = async (path: string, code: string): Promise<boolean> => {
    if (going.has(path) || (await codeAt(path)) !== code) return false;
    await contentAt(path);
    return codes.get(path) === code;
  };
  // A copy that somebody changed, or can have changed, counts only on one that is sure to stay: a kept one, or one that is known to be
  // changed too.
  const isSureToStay = async (path: string): Promise<boolean> => {
    if (isInKept(path.slice(kbRoot.length + 1))) return true;
    const held = await contentAt(path);
    return held.ok && (await texts.whose(path, held.value)) === 'changed';
  };
  // Whether the text of this old copy also stands in its note, or in a newer copy. The newest one of equal copies never counts
  // on another copy, so one of them stays.
  const standsElsewhere = async (path: string, code: string, isPrecious: boolean): Promise<boolean> => {
    const place = archivePlaceOf(path.slice(kbRoot.length + 1));
    if (place === undefined) return false;
    const same = (await foldersOf(place.path)).get(code) ?? [];
    for (const folder of newerPlaces(place.folder, same)) {
      const at = `${kbRoot}/${folder}${place.path}`;
      if ((await holdsNow(at, code)) && (!isPrecious || (await isSureToStay(at)))) return true;
    }
    return false;
  };
  const isFree = async (folder: string, paths: ReadonlyArray<string>): Promise<boolean> => {
    const held = await Promise.all(paths.map(async (path) => files.exists(`${folder}/${path}`)));
    return held.every((answer) => answer.ok && !answer.value);
  };
  // The first folder that holds none of these paths: an earlier version of the same note can be there with other words. None when
  // each of them has one, or when the disk does not say it: a move would write over those words.
  const roomFor = async (paths: ReadonlyArray<string>): Promise<Result<string, FilesError>> => {
    for (const name of keptFolders()) if (await isFree(`${kbRoot}/_archive/${name}`, paths)) return ok(name);
    return err({ kind: 'write-failed', path: `${kbRoot}/_archive/${KEPT_FOLDER}`, message: NO_ROOM });
  };
  // Says what the folder is. It is not written again, so a person can change it or delete it.
  const explain = async (): Promise<void> => {
    const page = `${kbRoot}/_archive/${KEPT_FOLDER}/${KEPT_PAGE}`;
    const there = await files.exists(page);
    if (there.ok && !there.value) await files.writeText(page, keptPage());
  };
  const judge = async (path: string): Promise<Standing> => {
    found.delete(path);
    const held = await contentAt(path);
    if (!held.ok) return held.error.kind === 'not-found' ? 'gone' : 'unknown';
    const said = await texts.whose(path, held.value);
    if (said === 'own') return said;
    const whose = said === 'unknown' && !(await texts.isRead(path)) ? 'unread' : said;
    const code = contentCode(held.value);
    if (await standsElsewhere(path, code, whose !== 'unknown')) {
      found.set(path, code);
      return 'own';
    }
    return whose;
  };
  const moveAside = async (paths: ReadonlyArray<string>): Promise<Result<ReadonlyArray<string>, FilesError>> => {
    const inKb = paths.map((path) => path.slice(kbRoot.length + 1));
    const room = await roomFor(inKb);
    if (!room.ok) return room;
    const name = `${ARCHIVE_FOLDER}/${room.value}`;
    const planned = inKb.length === 0 ? ok(undefined) : await moves.plan(inKb.map((path) => ({ from: path, to: `${name}/${path}` })));
    if (!planned.ok) return planned;
    const folder = `${kbRoot}/${name}`;
    const moved: { readonly from: string; readonly to: string }[] = [];
    for (const path of inKb) {
      const [from, to] = [`${kbRoot}/${path}`, `${folder}/${path}`];
      const done = await files.move(from, to);
      if (!done.ok) {
        for (const { from: place, to: aside } of moved) await files.move(aside, place);
        return err(done.error);
      }
      moved.push({ from, to });
    }
    for (const { from } of moved) await texts.removed(from);
    folders = undefined;
    byCode.clear();
    if (moved.length > 0) await explain();
    return ok(moved.map(({ to }) => to));
  };
  // One after the other: files that a prune deletes in the same moment would else take the same place, and write over the list of the moves.
  let last: Promise<unknown> = Promise.resolve();
  const keepAside: OwnWords['keepAside'] = async (paths) => {
    const mine = last.then(async () => moveAside(paths));
    last = mine.catch(() => undefined);
    return mine;
  };
  return {
    kbRoot,
    lookAgain: (archived) => {
      folders = archived === undefined ? undefined : Promise.resolve(foldersIn(archived));
      byCode.clear();
      codes.clear();
    },
    unnamed: moves.made,
    judge,
    letGo: async (path) => {
      const held = await contentAt(path);
      if (!held.ok) return false;
      found.set(path, contentCode(held.value));
      return true;
    },
    judgeAgain: async (path) => {
      const code = found.get(path);
      if (code === undefined) return judge(path);
      const held = await contentAt(path);
      return held.ok && contentCode(held.value) === code ? 'own' : judge(path);
    },
    wouldGo: (paths) => {
      for (const path of paths) going.add(path);
    },
    keepAside,
  };
};

// The one way to delete a file, whoever asks: a prune, or a later run for a file that did not let go. It looks at the file
// as it is on the disk now. Only a text of this tool is deleted, and a copy in the archive with another one stays where it is.
// A file that a stopped run left half-way is no note, and nobody writes in one.
export const removeOwn = async (words: OwnWords, remove: RemoveFile, path: string): ReturnType<RemoveFile> => {
  const standing = isLeftover(path) ? 'own' : await words.judgeAgain(path);
  if (standing === 'own' || standing === 'gone') return remove(path);
  if (path.startsWith(`${words.kbRoot}/_archive/`)) return ok(undefined);
  const kept = await words.keepAside([path]);
  return kept.ok ? ok(undefined) : kept;
};
