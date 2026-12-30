import { contentHash } from '../domain/content-hash.ts';
import { parseJson } from '../domain/utilities/parse-json.ts';
import type { Files, RemoveFolder } from './ports/files.ts';
import type { Logger } from './ports/logger.ts';
import type { LinkedFile, MailAttachment } from './ports/mail-reader.ts';

// What a run read of a long conversation, one small folder for each message, so that a run which is stopped goes on where it was, at
// whatever moment that is: a conversation is written only as a whole, and one of some hundred mails can take longer than a run. It
// stays for a conversation that was slow once, since each new mail in it would have all the others read again.
export const UNFINISHED_FOLDER = '.unfinished';

export type KeptText = {
  readonly text: string;
  // Set for a message that got only its plain text: why, on which day, and with which version of the library.
  readonly simple?: { readonly why: string; readonly day: string; readonly library: string };
};

// What a message carries. Links that the source refused are not kept: a later write asks for them again.
export type KeptFiles = { readonly attachments: ReadonlyArray<MailAttachment>; readonly links?: ReadonlyArray<LinkedFile> };

export type KeptMessages = {
  // Whether an earlier run, or this one, kept a message of this conversation.
  readonly isSlow: () => boolean;
  readonly textOf: (messageId: string) => Promise<KeptText | undefined>;
  readonly filesOf: (messageId: string) => Promise<KeptFiles | undefined>;
  readonly keepText: (messageId: string, text: KeptText) => Promise<void>;
  readonly keepFiles: (messageId: string, files: KeptFiles) => Promise<void>;
  // Lets go of the messages that the conversation does not hold any more.
  readonly onlyFor: (messageIds: ReadonlyArray<string>) => Promise<void>;
};

export type KeptMessagesDeps = { readonly files: Files; readonly logger: Logger; readonly forget?: RemoveFolder };

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

// Two messages never share this much of a hash, and a path below a long folder name still fits on Windows.
const NAME_LENGTH = 32;

// One folder for each message, since the disk lists folders and not files.
const nameOf = (messageId: string): string => contentHash(new TextEncoder().encode(messageId)).slice(0, NAME_LENGTH);

// The point before the name says that this is no file of an item: a run that finds a file which no item has puts it under the archive.
const TEXT = '.text.json';
const FILES = '.files.json';

const isText = (value: unknown): boolean => isRecord(value) && typeof value['text'] === 'string' && (value['simple'] === undefined || isRecord(value['simple']));

const isFiles = (value: unknown): boolean => isRecord(value) && Array.isArray(value['attachments']) && (value['links'] === undefined || Array.isArray(value['links']));

export const openKeptMessages = async ({ files, logger, forget }: KeptMessagesDeps, folder: string): Promise<KeptMessages> => {
  const listed = await files.listDirectoryNames(folder);
  const names = new Set(listed.ok ? listed.value : []);

  // A file that a stop left half written, or that somebody changed, counts as none: the message is read again.
  const read = async <T>(messageId: string, file: string, isKept: (value: unknown) => boolean): Promise<T | undefined> => {
    const name = nameOf(messageId);
    if (!names.has(name)) return undefined;
    const text = await files.readText(`${folder}/${name}/${file}`);
    const value = text.ok ? parseJson(text.value) : text;
    return value.ok && isKept(value.value) ? (value.value as T) : undefined;
  };

  const keep = async (messageId: string, file: string, value: KeptText | KeptFiles): Promise<void> => {
    const name = nameOf(messageId);
    const written = await files.writeText(`${folder}/${name}/${file}`, JSON.stringify(value));
    if (written.ok) names.add(name);
    else logger.warn('message.unkept', { cause: written.error.kind });
  };

  return {
    isSlow: () => names.size > 0,
    textOf: async (messageId) => read<KeptText>(messageId, TEXT, isText),
    filesOf: async (messageId) => read<KeptFiles>(messageId, FILES, isFiles),
    keepText: async (messageId, text) => keep(messageId, TEXT, text),
    keepFiles: async (messageId, kept) => keep(messageId, FILES, kept),
    onlyFor: async (messageIds) => {
      const own = new Set(messageIds.map(nameOf));
      for (const name of [...names].filter((one) => !own.has(one))) await forget?.(`${folder}/${name}`);
    },
  };
};

export const unfinishedFolder = (root: string, threadId: string): string => `${root}/${UNFINISHED_FOLDER}/${threadId}`;

// The conversations of a source with something kept.
export const slowThreads = async (files: Files, root: string): Promise<ReadonlySet<string>> => {
  const listed = await files.listDirectoryNames(`${root}/${UNFINISHED_FOLDER}`);
  return new Set(listed.ok ? listed.value : []);
};

// Lets go of what was kept of a conversation that the source has no more: one that was deleted, or that a prune took.
export const forgetSlowThreads = async (deps: KeptMessagesDeps, root: string, isHeld: (threadId: string) => boolean): Promise<void> => {
  for (const threadId of await slowThreads(deps.files, root)) if (!isHeld(threadId)) await deps.forget?.(unfinishedFolder(root, threadId));
};
