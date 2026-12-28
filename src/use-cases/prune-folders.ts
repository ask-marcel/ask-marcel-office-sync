import { archiveUnits, copyUnits, pickedUnits } from '../domain/prune-folders.ts';
import type { FolderFile } from '../domain/prune-folders.ts';
import type { PruneUnit } from '../domain/prune-mail.ts';
import { ok } from '../domain/result.ts';
import { isBefore } from '../domain/sync-window.ts';
import type { Files } from './ports/files.ts';
import type { PruneDisk } from './ports/prune-disk.ts';
import type { OwnWords } from './own-words.ts';
import type { SourcePrune } from './prune-steps.ts';

export type FolderPruneDeps = { readonly files: Pick<Files, 'listDirectoryNames'>; readonly disk: PruneDisk; readonly kbRoot: string; readonly words?: OwnWords };

const filesUnder = async (deps: FolderPruneDeps, folder: string): Promise<ReadonlyArray<FolderFile>> => {
  const listed = await deps.disk.tree(folder);
  return listed.ok ? listed.value : [];
};

const namesUnder = async (deps: FolderPruneDeps, folder: string): Promise<ReadonlyArray<string>> => {
  const listed = await deps.files.listDirectoryNames(folder);
  return listed.ok ? listed.value : [];
};

// A folder that keeps no state: its units go with their row first, then their files. A run killed
// during the deletes leaves part of a unit, which the next prune finds as old as before.
const noState = (name: string, root: string, units: ReadonlyArray<PruneUnit>): ReadonlyArray<SourcePrune> =>
  units.length === 0 ? [] : [{ name, root, units, owed: [], commit: async () => ok(undefined), indexes: async () => undefined }];

// Whether each file of a day folder can go. Only an old folder is looked at.
const isWhole = async (words: OwnWords | undefined, unit: PruneUnit, limit: string): Promise<boolean> => {
  if (words === undefined || !isBefore(unit.facts.age ?? limit, limit)) return true;
  for (const path of unit.files) if (['changed', 'unknown', 'unread'].includes(await words.judge(path))) return false;
  return true;
};

// The day folders of `_archive/`. One with a copy that must stay is judged copy by copy.
export const archivePrunes = async (deps: FolderPruneDeps, limit: string): Promise<ReadonlyArray<SourcePrune>> => {
  const root = `${deps.kbRoot}/_archive`;
  const folders = await Promise.all((await namesUnder(deps, root)).map(async (name) => ({ name, files: (await filesUnder(deps, `${root}/${name}`)).map((file) => file.path) })));
  deps.words?.lookAgain(folders.flatMap(({ files }) => files));
  const units: PruneUnit[] = [];
  for (const unit of archiveUnits(deps.kbRoot, folders)) units.push(...((await isWhole(deps.words, unit, limit)) ? [unit] : copyUnits(deps.kbRoot, unit)));
  return noState('_archive', root, units);
};

// What `ask-marcel-office-sync get` fetched: each thread folder under `Picked/Mailbox/threads/`, and each file under
// `Picked/Files/` and `Picked/Local/`. The pictures of `Picked/Mailbox/_inline/` stay: no state says
// which thread shows them.
export const pickedPrunes = async (deps: FolderPruneDeps): Promise<ReadonlyArray<SourcePrune>> => {
  const root = `${deps.kbRoot}/Picked`;
  const threadsRoot = `${root}/Mailbox/threads`;
  const threads = await Promise.all(
    (await namesUnder(deps, threadsRoot)).map(async (name) => ({ folder: `${threadsRoot}/${name}`, files: await filesUnder(deps, `${threadsRoot}/${name}`) }))
  );
  const picked = [...(await filesUnder(deps, `${root}/Files`)), ...(await filesUnder(deps, `${root}/Local`))];
  return noState('Picked', root, pickedUnits(deps.kbRoot, threads, picked));
};
