import { describe, expect, it } from 'bun:test';
import type { ChatsState } from '../domain/chat-state.ts';
import { PAGE_TWICE } from '../domain/page-twice.ts';
import { ok } from '../domain/result.ts';
import { createChatReaderFromCall } from '../infra/chat-reader-marcel.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createConvertFile } from '../use-cases/convert-file.ts';
import { createSyncChats } from '../use-cases/sync-chats.ts';
import type { SourceRun } from '../use-cases/sync-site.ts';

const CHAT = '19:aaa111@thread.v2';
const STATE = 'kb/Chats/.sync-state.json';
const DAYS = ['2026-11-11', '2026-11-12', '2026-11-13'];
const NOTES = DAYS.map((day) => `kb/Chats/Budget review/${day}.md`);

const entry = (day: string): Record<string, unknown> => ({
  id: day,
  composetime: `${day}T10:00:00.0000000Z`,
  messagetype: 'Text',
  imdisplayname: 'Jane Doe',
  content: `message of ${day}`,
});

const CHATS = { chats: [{ id: CHAT, title: 'Budget review', members: [], lastMessage: { composeTime: '2026-11-13T10:00:00.0000000Z' } }], hasMoreData: false };
const WHOLE = { messages: DAYS.map(entry), hasMore: false };
// The newest day, and then the same place again and again.
const TWICE = { messages: [entry('2026-11-13')], hasMore: true, nextSyncState: 'https://teams.example/same' };

const run = async (files: FilesFake, history: Readonly<Record<string, unknown>>): Promise<SourceRun> => {
  const answers: Readonly<Partial<Record<string, unknown>>> = { 'get-current-user': { id: 'me' }, 'list-teams-chats-with-messages': CHATS, 'list-teams-chat-history': history };
  const [drive, logger, progress, clock] = [createDriveReaderFake(), createLoggerFake(), createProgressFake(), createClockFake('2026-11-14T01:00:00Z')];
  const syncChats = createSyncChats({
    reader: createChatReaderFromCall(async (name) => ok(answers[name] ?? {})),
    drive,
    files,
    clock,
    logger,
    progress,
    kbRoot: 'kb',
    timezone: 'UTC',
    convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }),
  });
  const done = await syncChats({ dryRun: false, concurrency: 1, maxBytes: 1024, all: true });
  if (!done.ok) throw new Error(done.error.message);
  return done.value;
};

const stateOf = (files: FilesFake): ChatsState => JSON.parse(files.written.get(STATE) ?? '') as ChatsState;

// A chat that is read whole again, as one of which the first day is made a second time.
const readAgain = (files: FilesFake): void => {
  const state = stateOf(files);
  const chats = Object.entries(state.chats).map(([id, record]) => {
    const days = Object.entries(record.days).map(([day, filed]) => [day, day === DAYS[0] ? { ...filed, hash: '' } : filed]);
    return [id, { ...record, lastMessageAt: '', days: Object.fromEntries(days) }];
  });
  files.written.set(STATE, JSON.stringify({ ...state, chats: Object.fromEntries(chats) }));
};

describe('a chat of which Teams gives the same page two times', () => {
  it('keeps the note of each day, says that the rest is not known at each run, and is read whole when Teams gives it', async () => {
    const files = createFilesFake();
    await run(files, WHOLE);
    readAgain(files);

    const cut = [await run(files, TWICE), await run(files, TWICE)];
    const after = await run(files, WHOLE);

    for (const { summary, notes } of cut) {
      expect(summary).toMatchObject({ archived: 0, failed: 1 });
      expect(notes.failed).toEqual([{ path: 'Budget review', reason: `its messages could not be read: ${PAGE_TWICE}`, chatId: CHAT }]);
    }
    expect(files.moves).toHaveLength(0);
    expect(NOTES.filter((path) => files.written.has(path))).toEqual(NOTES);
    expect(after.summary).toMatchObject({ archived: 0, failed: 0 });
    expect(Object.keys(stateOf(files).chats[CHAT]?.days ?? {})).toEqual(DAYS);
  });
});
