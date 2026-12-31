import { describe, expect, it } from 'bun:test';
import type { DriveItem } from '../domain/drive-item.ts';
import { emptyMailboxState, filesWait, parseMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { MailboxState } from '../domain/mail-state.ts';
import type { MailMessage } from '../domain/mail-message.ts';
import type { ReportEntry } from '../domain/report.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import type { MailAttachmentSeed } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createKeptDisk, createRunClock, mailOf } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk } from '../test-helpers/slow-conversation.ts';
import { createConvertAttachment } from './convert-attachment.ts';
import { createConvertFile } from './convert-file.ts';
import type { LinkedFile } from './ports/mail-reader.ts';
import { createRenderThread } from './render-thread.ts';
import { createSyncMailbox } from './sync-mailbox.ts';

// A conversation whose files take longer than its time in a run: 12 files, 100 seconds for each, and 500 seconds in each run.

const STATE = 'kb/Mailbox/.sync-state.json';
const THREAD = threadIdOf('files');
const WAITS = 'throttled: the time of its conversation in this run was over, and the next run goes on with its files';

const fileOf = (at: number, over: Partial<MailAttachmentSeed> = {}): MailAttachmentSeed => ({
  id: `att-${at}`,
  name: `Plan ${at}.docx`,
  contentType: 'application/octet-stream',
  size: 10,
  isInline: false,
  ...over,
});
const FILES = Array.from({ length: 12 }, (_, at) => fileOf(at));

const REPORT: DriveItem = {
  id: 'i1',
  name: 'Report.docx',
  kind: 'file',
  size: 10,
  path: 'Report.docx',
  lastModified: '2026-12-19T09:00:00Z',
  cTag: 'c1',
  webUrl: 'https://example.sharepoint.com/sites/g/Report.docx',
};

type Given = {
  readonly attachments?: ReadonlyArray<MailAttachmentSeed>;
  readonly mail?: Partial<MailMessage>;
  readonly links?: ReadonlyArray<LinkedFile>;
  readonly items?: Readonly<Record<string, DriveItem>>;
  readonly isOverAtOnce?: boolean;
};
type Ran = { readonly calls: ReadonlyArray<string>; readonly drive: ReadonlyArray<string>; readonly state: MailboxState; readonly failed: ReadonlyArray<ReportEntry> };

const runOnce = async (disk: KeptDisk, { attachments = FILES, mail = {}, links = [], items, isOverAtOnce = false }: Given = {}): Promise<Ran> => {
  const clock = createRunClock();
  const message = mailOf('files', { hasAttachments: true, ...mail });
  const fake = createMailReaderFake({
    folders: [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 1 }],
    pages: [{ messages: disk.written.has(STATE) ? [] : [message], skipped: 0, deltaLink: 'cursor' }],
    conversations: { 'conv-files': [message] },
    attachments: { files: attachments },
    links: { files: links },
    bodies: { files: links.map(({ url }) => `[file](${url})`).join('\n') },
  });
  const reader = {
    ...fake,
    attachmentBytes: async (messageId: string, id: string): ReturnType<typeof fake.attachmentBytes> => {
      clock.pass(100);
      return fake.attachmentBytes(messageId, id);
    },
  };
  const [logger, progress, drive, { files }] = [createLoggerFake(), createProgressFake(), createDriveReaderFake({ items }), disk];
  const renderThread = createRenderThread({
    ...{ progress, reader, drive, files, logger, clock },
    sourceName: 'Mailbox',
    mailboxRoot: 'kb/Mailbox',
    timezone: 'Europe/Paris',
    convertAttachment: createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown }),
    convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }),
  });
  const sync = createSyncMailbox({ reader, files, renderThread, clock, logger, progress, kbRoot: 'kb', timezone: 'Europe/Paris' });
  const time = { isOver: () => false, partOf: () => () => false, ofThread: () => () => isOverAtOnce || clock.now() >= 500_000 };
  const ran = await sync({ maxBytes: 1_000_000, dryRun: false, concurrency: 1, time });
  const state = parseMailboxState(JSON.parse(disk.written.get(STATE) ?? 'null'));
  if (!ran.ok || !state.ok) throw new Error('the run did not end well');
  return { calls: fake.calls, drive: drive.calls, state: state.value, failed: ran.value.notes.failed };
};

const fetched = ({ calls }: Ran): ReadonlyArray<string> => calls.filter((call) => call.startsWith('attachmentBytes:')).map((call) => call.split(':')[1] ?? '');
const noteOf = ({ written }: KeptDisk): string => [...written].find(([path]) => path.endsWith('/subject-files.md'))?.[1] ?? '';

describe('a conversation whose files take longer than its time', () => {
  it('has its note after the first run, and each run after it fetches only what is not there', async () => {
    const disk = createKeptDisk();
    const first = await runOnce(disk);

    expect(fetched(first)).toStrictEqual(['att-0', 'att-1', 'att-2', 'att-3', 'att-4']);
    expect(noteOf(disk)).toContain('Plan 11.docx');
    expect(first.state.pending).toStrictEqual([]);
    expect(first.failed).toHaveLength(7);
    expect(first.failed[0]?.reason).toBe(WAITS);

    const second = await runOnce(disk);
    const third = await runOnce(disk);

    expect(fetched(second)).toStrictEqual(['att-5', 'att-6', 'att-7', 'att-8', 'att-9']);
    expect(fetched(third)).toStrictEqual(['att-10', 'att-11']);
    expect(third.failed).toStrictEqual([]);
    expect(third.state.retry).toStrictEqual({});
    const cards = [...disk.written].filter(([path]) => path.endsWith('.docx.md')).map(([, text]) => text);
    expect(cards).toHaveLength(12);
    expect(cards.filter((text) => text.includes(WAITS))).toStrictEqual([]);
  });

  it('counts no try, however many runs it takes', async () => {
    const disk = createKeptDisk();
    let ran = await runOnce(disk, { isOverAtOnce: true });
    for (let at = 0; at < 5; at += 1) ran = await runOnce(disk, { isOverAtOnce: true });

    expect(ran.state.retry[THREAD]).toStrictEqual({ attempts: 0, reason: expect.stringContaining(WAITS) });
    expect(filesWait(ran.state.retry[THREAD])).toBe(true);
    expect(fetched(ran)).toStrictEqual([]);
  });

  it('keeps the tries it had for another reason', async () => {
    const disk = createKeptDisk();
    const { state } = await runOnce(disk, { isOverAtOnce: true });
    disk.written.set(STATE, serializeMailboxState({ ...state, retry: { [THREAD]: { attempts: 2, reason: 'transient: x' } } }));

    expect((await runOnce(disk, { isOverAtOnce: true })).state.retry[THREAD]?.attempts).toBe(2);
  });

  it('fetches the files of a draft again, since they can be others under the same names', async () => {
    const disk = createKeptDisk();
    await runOnce(disk, { mail: { isDraft: true } });

    expect(fetched(await runOnce(disk, { mail: { isDraft: true } }))[0]).toBe('att-0');
  });

  it('leaves an attached mail and a linked document for the next run too', async () => {
    const disk = createKeptDisk();
    const links = [{ driveId: 'd1', itemId: 'i1', name: 'Report.docx', url: 'https://example.sharepoint.com/sites/g/Report.docx' }];
    const attachments = [fileOf(0, { name: 'Forwarded mail', kind: 'item' })];
    const ran = await runOnce(disk, { attachments, links, items: { i1: REPORT }, isOverAtOnce: true });

    expect(ran.calls.filter((call) => call.startsWith('attachmentMarkdown'))).toStrictEqual([]);
    // It asks what the document is, and does not fetch it.
    expect(ran.drive).toStrictEqual(['item:i1']);
    expect(ran.failed.map(({ reason }) => reason)).toContain(WAITS);
    expect(filesWait(ran.state.retry[THREAD])).toBe(true);
  });
});

it('nothing waits for a conversation with no record', () => {
  expect(filesWait(emptyMailboxState().retry['none'])).toBe(false);
});
