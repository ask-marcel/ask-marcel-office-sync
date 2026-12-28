import { contentCode } from '../domain/note-texts.ts';
import type { Content } from '../domain/note-texts.ts';
import { KEPT_FOLDER, KEPT_PAGE, archivePlaceOf, keptFolders, keptPage, newerPlaces } from '../domain/kept-aside.ts';
import { isLeftover } from '../domain/leftover-file.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import type { NoteTexts, Whose } from './note-texts.ts';
import type { Files, FilesError, RemoveFile } from './ports/files.ts';

// What a prune has to know of a file before it deletes it. `own`: it is the last text of this tool, or the same text stays
// at another place. `gone`: there is no such file. `changed`: somebody changed it. `unknown`: no record says it, or it does not read.
export type Standing = Whose | 'gone';

export type OwnWords = {
  readonly kbRoot: string;
  // `strict`: the prune deletes files of which nobody knows too, so a changed file does not go for a text at another place.
  readonly judge: (path: string, strict?: boolean) => Promise<Standing>;
  // Lets a file go of which nobody knows, with the text that it has now, since the person asked for it. Not one that does not read, and
  // none while its record does not: that one can say that somebody changed it.
  readonly letGo: (path: string) => Promise<boolean>;
  // The same look right before the delete. A copy that could go since its text stands at another place can still go with the same
  // text: the prune deletes that other one in the same moment only when it is of this tool.
  readonly judgeAgain: (path: string) => Promise<Standing>;
  // A dry run says which files the prune would have deleted by now, so none of them counts as the place where a text stands.
  readonly wouldGo: (paths: ReadonlyArray<string>) => void;
  // Moves these files as they are out of the way of every prune, all of them or none, and says where they are.
  readonly keepAside: (paths: ReadonlyArray<string>) => Promise<Result<ReadonlyArray<string>, FilesError>>;
};

export type OwnWordsDeps = {
  // The disk itself: a move here is no change that a sync has to tell of.
  readonly files: Pick<Files, 'readText' | 'readBytes' | 'writeText' | 'move' | 'exists' | 'listDirectoryNames'>;
  readonly texts: Pick<NoteTexts, 'whose' | 'removed' | 'isRead'>;
  readonly kbRoot: string;
};

const isSame = (one: Content, other: Content): boolean => contentCode(one) === contentCode(other);

export const createOwnWords = ({ files, texts, kbRoot }: OwnWordsDeps): OwnWords => {
  const going = new Set<string>();
  const found = new Map<string, string>();
  const contentAt = async (path: string): Promise<Result<Content, FilesError>> => (path.endsWith('.md') ? files.readText(path) : files.readBytes(path));
  const archived = async (): Promise<ReadonlyArray<string>> => {
    const names = await files.listDirectoryNames(`${kbRoot}/_archive`);
    return names.ok ? names.value : [];
  };
  // Whether the text of this old copy also stands in its note, or in a newer copy. The newest one of equal copies never counts
  // on another copy, so one of them stays.
  const standsElsewhere = async (path: string, held: Content): Promise<boolean> => {
    const place = archivePlaceOf(path.slice(kbRoot.length + 1));
    if (place === undefined) return false;
    for (const folder of newerPlaces(place.folder, await archived())) {
      const at = `${kbRoot}/${folder}${place.path}`;
      const other = await contentAt(at);
      if (!going.has(at) && other.ok && isSame(other.value, held)) return true;
    }
    return false;
  };
  const isFree = async (folder: string, paths: ReadonlyArray<string>): Promise<boolean> => {
    const held = await Promise.all(paths.map(async (path) => files.exists(`${folder}/${path}`)));
    return held.every((answer) => answer.ok && !answer.value);
  };
  // The first folder that holds none of these paths: an earlier version of the same note can be there with other words.
  const roomFor = async (paths: ReadonlyArray<string>): Promise<string> => {
    const names = keptFolders();
    for (const name of names) if (await isFree(`${kbRoot}/_archive/${name}`, paths)) return name;
    return names.at(-1) ?? KEPT_FOLDER;
  };
  // Says what the folder is. It is not written again, so a person can change it or delete it.
  const explain = async (): Promise<void> => {
    const page = `${kbRoot}/_archive/${KEPT_FOLDER}/${KEPT_PAGE}`;
    const there = await files.exists(page);
    if (there.ok && !there.value) await files.writeText(page, keptPage());
  };
  const judge = async (path: string, strict = false): Promise<Standing> => {
    found.delete(path);
    const held = await contentAt(path);
    if (!held.ok) return held.error.kind === 'not-found' ? 'gone' : 'unknown';
    const whose = await texts.whose(path, held.value);
    if (whose === 'own' || (strict && whose === 'changed')) return whose;
    if (!(await standsElsewhere(path, held.value))) return whose;
    found.set(path, contentCode(held.value));
    return 'own';
  };
  return {
    kbRoot,
    judge,
    letGo: async (path) => {
      const held = await contentAt(path);
      if (!held.ok || !(await texts.isRead(path))) return false;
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
    keepAside: async (paths) => {
      const inKb = paths.map((path) => path.slice(kbRoot.length + 1));
      const folder = `${kbRoot}/_archive/${await roomFor(inKb)}`;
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
      if (moved.length > 0) await explain();
      return ok(moved.map(({ to }) => to));
    },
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
