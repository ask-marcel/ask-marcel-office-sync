import type { MailFolder } from './mail-folder.ts';

// The two folders that a run with a time limit reads before all others: what came in, and what was sent. Their ids are found like
// that of the trash (`well-known-folders.ts`), and are kept apart from it: a draft in one of these is a live one.
export const MAIN_FOLDERS = { inbox: 'inbox', sentItems: 'sentitems' } as const;

export type MainKey = keyof typeof MAIN_FOLDERS;

export type MainName = (typeof MAIN_FOLDERS)[MainKey];

export type MainFolders = { readonly [key in MainKey]?: string };

const KEYS: ReadonlyArray<MainKey> = ['inbox', 'sentItems'];

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

// Absent from a state that no run with a limit wrote.
export const parseMainFolders = (raw: unknown): { readonly mainFolders?: MainFolders } => {
  if (!isRecord(raw)) return {};
  return { mainFolders: Object.fromEntries(KEYS.flatMap((key) => (typeof raw[key] === 'string' ? [[key, raw[key]] as const] : []))) };
};

export const unknownMain = (known: MainFolders | undefined): ReadonlyArray<MainKey> => KEYS.filter((key) => known?.[key] === undefined);

// `main` has its own part of the time, `other` what is left of it, and `rest` goes on with a main folder when the others are read.
export type FolderTurn = { readonly folder: MailFolder; readonly as: 'main' | 'other' | 'rest' };

export const turnsOf = (folders: ReadonlyArray<MailFolder>, known: MainFolders | undefined): ReadonlyArray<FolderTurn> => {
  const main = KEYS.flatMap((key) => folders.filter(({ id }) => id === known?.[key]));
  return [
    ...main.map((folder) => ({ folder, as: 'main' as const })),
    ...folders.filter((folder) => !main.includes(folder)).map((folder) => ({ folder, as: 'other' as const })),
    ...main.map((folder) => ({ folder, as: 'rest' as const })),
  ];
};
