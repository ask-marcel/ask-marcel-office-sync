import type { MailMessage } from '../domain/mail-message.ts';
import { ok } from '../domain/result.ts';
import type { Clock } from '../use-cases/ports/clock.ts';
import type { Files, RemoveFolder } from '../use-cases/ports/files.ts';
import type { ThreadReader } from '../use-cases/ports/mail-reader.ts';
import { createFilesFake } from './files-fake.ts';
import type { FilesFake } from './files-fake.ts';

// A conversation of many mails, on a disk that stays between runs, and a clock that goes on while a mail is read.

export type KeptDisk = { readonly files: Files; readonly written: FilesFake['written']; readonly remove: RemoveFolder };

// Lists the folders of what was written, and no file, as a disk does.
export const createKeptDisk = (texts: Readonly<Record<string, string>> = {}): KeptDisk => {
  const fake = createFilesFake({ texts });
  const { written } = fake;
  const listDirectoryNames: Files['listDirectoryNames'] = async (folder) => {
    const inside = [...written.keys()].filter((path) => path.startsWith(`${folder}/`)).map((path) => path.slice(folder.length + 1).split('/'));
    return ok([...new Set(inside.flatMap(([name = '', ...rest]) => (rest.length === 0 ? [] : [name])))]);
  };
  const remove: RemoveFolder = async (gone) => {
    for (const path of [...written.keys()]) if (path === gone || path.startsWith(`${gone}/`)) written.delete(path);
    return ok(undefined);
  };
  return { files: { ...fake, listDirectoryNames }, written, remove };
};

export type RunClock = Clock & { readonly now: () => number; readonly pass: (seconds: number) => void };

export const createRunClock = (): RunClock => {
  const start = Date.parse('2026-12-20T08:00:00Z');
  let time = 0;
  return {
    nowIso: () => new Date(start + time).toISOString(),
    now: () => time,
    pass: (seconds) => {
      time += seconds * 1000;
    },
  };
};

export const mailOf = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({
  id,
  conversationId: `conv-${id}`,
  subject: `Subject ${id}`,
  received: '2026-12-19T09:00:00Z',
  hasAttachments: false,
  from: { name: 'Jane Doe', address: 'jane@example.com' },
  to: [],
  isDeleted: false,
  ...over,
});

const pad = (at: number): string => String(at).padStart(3, '0');

export const conversationOf = (count: number): ReadonlyArray<MailMessage> =>
  Array.from({ length: count }, (_, at) => mailOf(`big-${pad(at)}`, { conversationId: 'conv-big', subject: 'Page changed', received: `2026-12-18T09:00:00.${pad(at)}Z` }));

// Each mail takes this long to read. A run that is killed never gets the answer it waits for: `isKilled` says when that is.
export const slowly = <R extends ThreadReader>(reader: R, clock: RunClock, secondsOf: (messageId: string) => number, isKilled: () => boolean = () => false): R => ({
  ...reader,
  messageMarkdown: async (messageId: string) => {
    clock.pass(secondsOf(messageId));
    return isKilled() ? new Promise<never>(() => undefined) : reader.messageMarkdown(messageId);
  },
});

// Long enough for all the other work that a run in memory can still do.
export const unlessKilled = async <T>(run: Promise<T>): Promise<T | undefined> => Promise.race([run, Bun.sleep(200).then(() => undefined)]);
