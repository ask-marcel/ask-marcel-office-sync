import { expect, it } from 'bun:test';
import { emptyGroupState, serializeGroupState } from '../domain/group-state.ts';
import { emptyMailboxState, serializeMailboxState } from '../domain/mail-state.ts';
import type { ThreadRecord } from '../domain/mail-state.ts';
import type { MessageRecord } from '../domain/message-record.ts';
import { ok } from '../domain/result.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createPruneDiskFake } from '../test-helpers/prune-disk-fake.ts';
import { createPrune } from './prune.ts';

const MAIL = 'kb/Mailbox';
const GROUP = 'kb/Group inboxes/Northwind';

const message = (id: string, received: string): MessageRecord => ({
  ...{ id, received, subject: 'Budget 2027', to: [], cc: [], folder: 'Inbox', folderId: 'inbox', flag: 'notFlagged' },
  ...{ importance: 'normal', categories: [], draft: false, internetMessageId: `<${id}@contoso.example>`, preview: '', attachments: [], linked: [] },
});

const thread = (id: string, day: string): ThreadRecord => ({
  folder: `${day}-${id}`,
  conversationIds: [`conv-${id}`],
  file: `threads/${day}-${id}/note.md`,
  messageIds: [id],
  lastMessage: `${day}T09:00:00Z`,
  attachments: [],
  inlineImages: [],
  messages: [message(id, `${day}T09:00:00Z`)],
});

const THREADS = { old: thread('old', '2026-09-01'), fresh: thread('fresh', '2026-12-01') };

const prune = async (dryRun: boolean, refused?: string): Promise<ReadonlyArray<string>> => {
  const texts = {
    [`${MAIL}/.sync-state.json`]: serializeMailboxState({ ...emptyMailboxState(), threads: THREADS }),
    [`${GROUP}/.sync-state.json`]: serializeGroupState({ ...emptyGroupState('g1', 'Northwind'), threads: THREADS }),
    ...Object.fromEntries([MAIL, GROUP].flatMap((root) => Object.values(THREADS).map(({ file }) => [`${root}/${file}`, '# Note']))),
  };
  const files = createFilesFake({ texts });
  const gone: string[] = [];
  await createPrune({
    files: {
      ...files,
      writeText: async (path, text) => (path === refused ? { ok: false, error: { kind: 'write-failed', path, message: 'the disk is full' } } : files.writeText(path, text)),
    },
    disk: createPruneDiskFake(files),
    forget: async (path) => {
      gone.push(path);
      return ok(undefined);
    },
    logger: createLoggerFake(),
    kbRoot: 'kb',
    timezone: 'UTC',
    today: () => '2026-12-02',
    sources: async () => ok([{ kind: 'group' as const, id: 'g1', name: 'Northwind', lastRun: '', fileCount: 0 }]),
    owesDelete: async () => undefined,
  })({ days: 7, dryRun, skip: [], keepFolders: [], keepList: new Set(), recordChanges: async () => ok(undefined) });
  return gone;
};

const KEPT = [`${MAIL}/.unfinished/old`, `${GROUP}/.unfinished/${threadIdOf('old')}`];

it('a prune takes what was kept of a slow conversation together with its note, and leaves the others', async () => {
  expect(new Set(await prune(false))).toStrictEqual(new Set(KEPT));
});

it('a dry run takes nothing, and neither does a prune whose state was not saved', async () => {
  expect(await prune(true)).toStrictEqual([]);
  expect(await prune(false, `${MAIL}/.sync-state.json`)).not.toContain(KEPT[0]);
});
