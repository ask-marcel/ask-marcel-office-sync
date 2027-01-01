import { serializeLeftOut } from '../domain/left-out-mail.ts';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import type { Change } from '../domain/change-row.ts';
import type { MailMessage } from '../domain/mail-message.ts';
import { emptyMailboxState, parseMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import { ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { createConvertAttachment } from '../use-cases/convert-attachment.ts';
import { createConvertFile } from '../use-cases/convert-file.ts';
import { createLeftOutStore, leftOutRule } from '../use-cases/left-out-store.ts';
import type { StepError } from '../use-cases/ports/step-error.ts';
import { createRenderThread } from '../use-cases/render-thread.ts';
import { createSyncMailbox } from '../use-cases/sync-mailbox.ts';
import type { SourceRun } from '../use-cases/sync-site.ts';
import { createClockFake } from './clock-fake.ts';
import { createDriveReaderFake } from './drive-reader-fake.ts';
import { createFilesFake } from './files-fake.ts';
import type { FilesFake } from './files-fake.ts';
import { createLoggerFake } from './logger-fake.ts';
import type { LoggerFake } from './logger-fake.ts';
import { createMailReaderFake } from './mail-reader-fake.ts';
import type { MailReaderSeed } from './mail-reader-fake.ts';
import { createProgressFake } from './progress-fake.ts';

// A mailbox that runs again and again on one copy, with the real writing of a conversation: what the list of left-out mail does is
// only to be seen in the notes, in the record, and in what was asked of Microsoft 365.
export const STATE = 'kb/Mailbox/.sync-state.json';
export const LIST = 'kb/.left-out.json';
export const SENDER: LeftOutEntry = { kind: 'sender', address: 'wiki@contoso.com', since: '2027-01-01' };

export const wikiMail = (id: string, over: Partial<MailMessage> = {}): MailMessage => ({
  id,
  conversationId: 'conv-1',
  subject: `Page ${id} changed`,
  received: `2027-01-03T09:00:0${id.slice(1, 2)}Z`,
  hasAttachments: false,
  from: { name: 'Wiki', address: 'wiki@contoso.com' },
  to: [],
  isDeleted: false,
  folderId: 'inbox',
  internetMessageId: `<${id.slice(0, 2)}@contoso.com>`,
  preview: `Opening of ${id}`,
  ...over,
});

export type Ran = { readonly run: Result<SourceRun, StepError>; readonly asked: ReadonlyArray<string>; readonly changes: ReadonlyArray<Change>; readonly logger: LoggerFake };

export type World = {
  readonly files: FilesFake;
  readonly leaveOut: (...entries: ReadonlyArray<LeftOutEntry>) => void;
  // One run in which the conversation holds these mails, and the folder gives those that are `news`.
  readonly sync: (held: ReadonlyArray<MailMessage>, news: ReadonlyArray<MailMessage>, more?: MailReaderSeed) => Promise<Ran>;
  readonly state: () => MailboxState;
  readonly note: () => string;
};

export const createLeftOutWorld = (): World => {
  const files = createFilesFake();
  const state = (): MailboxState => {
    const held = parseMailboxState(JSON.parse(files.written.get(STATE) ?? '{}'));
    return held.ok ? held.value : emptyMailboxState();
  };
  return {
    files,
    state,
    leaveOut: (...entries) => files.written.set(LIST, serializeLeftOut(entries)),
    note: () => files.written.get(`kb/Mailbox/${Object.values(state().threads)[0]?.file ?? ''}`) ?? '',
    sync: async (held, news, more = {}) => {
      const [logger, clock, progress] = [createLoggerFake(), createClockFake('2027-01-04T09:00:00.000Z'), createProgressFake()];
      const conversations = Object.fromEntries(Map.groupBy(held, ({ conversationId }) => conversationId));
      const folders = [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 5 }];
      const reader = createMailReaderFake({ folders, pages: [{ messages: news, skipped: 0, deltaLink: 'next' }], conversations, own: ['me@contoso.com'], ...more });
      const drive = createDriveReaderFake();
      const changes: Change[] = [];
      const common = { files, logger, clock, progress, timezone: 'UTC' };
      const renderThread = createRenderThread({
        ...common,
        reader,
        drive,
        sourceName: 'Mailbox',
        mailboxRoot: 'kb/Mailbox',
        convertAttachment: createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown }),
        convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }),
      });
      const run = await createSyncMailbox({ ...common, reader, renderThread, kbRoot: 'kb', leftOut: async () => leftOutRule(createLeftOutStore(files, 'kb'), logger) })({
        maxBytes: 1024,
        concurrency: 1,
        dryRun: false,
        recordChanges: async (rows) => {
          changes.push(...rows);
          return ok(undefined);
        },
      });
      return { run, asked: reader.calls, changes, logger };
    },
  };
};
