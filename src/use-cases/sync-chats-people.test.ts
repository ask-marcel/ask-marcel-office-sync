import { describe, expect, it } from 'bun:test';
import type { Chat, ChatPerson } from '../domain/chat.ts';
import { createChatReaderFake } from '../test-helpers/chat-reader-fake.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createConvertFile } from './convert-file.ts';
import { createSyncChats } from './sync-chats.ts';

const PEOPLE = 'kb/Chats/_meta/people.jsonl';
const JANE: ChatPerson = { id: '0000-jane', name: 'Jane Doe', email: 'jane@example.com' };
const LI: ChatPerson = { id: '0000-li', name: 'Li Wei', email: '' };

const chat = (id: string, topic: string): Chat => ({ id, kind: 'group', topic, members: ['Jane Doe'], lastMessageAt: '2026-09-11T09:00:00Z' });
const BUDGET = chat('19:b@thread.v2', 'Budget');
const PLANS = chat('19:a@thread.v2', 'Plans');

const run = async (
  files: FilesFake,
  people: ReadonlyArray<readonly [Chat, ReadonlyArray<ChatPerson> | undefined]>,
  only?: string,
  logger = createLoggerFake()
): Promise<Awaited<ReturnType<ReturnType<typeof createSyncChats>>>> => {
  const sent = ['2026-09-10T09:00:00Z', '2026-09-11T09:00:00Z'];
  const messages = sent.map((at, id) => ({ id: `m${id}`, author: 'Jane Doe', sent: at, text: 'Hello', files: [], pictures: 0, webUrl: '' }));
  const fake = createChatReaderFake({ chats: people.map(([one]) => one), messages: Object.fromEntries(people.map(([one]) => [one.id, messages])) });
  const shared = { files, clock: createClockFake('2026-09-12T10:00:00Z'), logger, progress: createProgressFake() };
  const drive = createDriveReaderFake();
  return createSyncChats({
    ...shared,
    drive,
    kbRoot: 'kb',
    timezone: 'UTC',
    convertFile: createConvertFile({ ...shared, reader: drive }),
    reader: {
      ...fake,
      listChats: async (_cutShort, told) => {
        for (const [one, others] of people) if (others !== undefined) told?.(one.id, others);
        return fake.listChats();
      },
    },
  })({ dryRun: false, concurrency: 4, maxBytes: 1024, ...(only === undefined ? { all: true } : { chat: only }) });
};

const linesOf = (files: FilesFake): ReadonlyArray<unknown> =>
  (files.written.get(PEOPLE) ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));

const budgetLine = {
  chat_id: BUDGET.id,
  kind: 'group',
  folder: 'Budget',
  last_message: '2026-09-11T09:00:00Z',
  days: ['2026-09-10', '2026-09-11'],
  members: [JANE, LI],
};

describe('who is in the chats of the copy', () => {
  it('has one line for each chat, with its days and the others in it', async () => {
    const files = createFilesFake();
    await run(files, [
      [BUDGET, [JANE, LI]],
      [PLANS, [LI]],
    ]);

    expect(linesOf(files)).toEqual([{ ...budgetLine, chat_id: PLANS.id, folder: 'Plans', members: [LI] }, budgetLine]);
  });

  it('names nobody of a chat that was not chosen', async () => {
    const files = createFilesFake();
    const both = [
      [BUDGET, [JANE]],
      [PLANS, [LI]],
    ] as const;
    await run(files, both, 'Budget');

    expect(files.written.get(PEOPLE)).not.toContain('Li Wei');
    expect(linesOf(files)).toHaveLength(1);
  });

  it('comes for each chat in the first update of an older copy, also for one with nothing new', async () => {
    const files = createFilesFake();
    await run(files, [[BUDGET, [JANE, LI]]]);
    files.written.delete(PEOPLE);
    await run(files, [[BUDGET, [JANE, LI]]]);

    expect(linesOf(files)).toEqual([budgetLine]);
  });

  it('is not written again when nothing changed, and keeps the people of a chat that the list does not have any more', async () => {
    const files = createFilesFake();
    await run(files, [[BUDGET, [JANE, LI]]]);
    const before = files.writeLog.length;
    await run(files, [[BUDGET, [JANE, LI]]]);
    await run(files, []);

    expect(files.writeLog.slice(before)).not.toContain(PEOPLE);
    expect(linesOf(files)).toEqual([budgetLine]);
  });

  it('has no line of a chat whose people Teams did not tell, and keeps those it told before', async () => {
    const files = createFilesFake();
    await run(files, [
      [BUDGET, undefined],
      [PLANS, [LI]],
    ]);
    expect(linesOf(files)).toHaveLength(1);
    await run(files, [[BUDGET, [JANE, LI]]]);
    await run(files, [[BUDGET, undefined]]);

    expect(linesOf(files)).toContainEqual(budgetLine);
  });

  it('is named as failed when it cannot be written', async () => {
    const logger = createLoggerFake();
    const done = await run(createFilesFake({ failWritesMatching: 'people.jsonl' }), [[BUDGET, [JANE]]], undefined, logger);

    expect(done.ok && done.value.notes.failed.map(({ path }) => path)).toEqual(['_meta/people.jsonl']);
    expect(done.ok && done.value.summary.failed).toBe(1);
    expect(logger.calls).toContainEqual({ level: 'warn', event: 'people.failed', meta: { cause: 'write-failed' } });
  });
});
