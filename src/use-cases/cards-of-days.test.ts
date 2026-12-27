import { describe, expect, it } from 'bun:test';
import { emptyChatsState, serializeChatsState } from '../domain/chat-state.ts';
import type { ChatRecord } from '../domain/chat-state.ts';
import { NOTHING_TO_MEND } from '../domain/mended-notes.ts';
import { ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMendSources } from './mend-sources.ts';
import { createRepairs } from './repairs.ts';

const STATE = 'kb/Chats/.sync-state.json';
const CARD = 'kb/Chats/Budget/_linked/Talk.eml.md';
const PULLED = { links: { u1: 'Talk.eml' }, versions: { u1: 'v1' } };

// Whether the run counts the card of a saved mail as one that a repair writes again. Its day waits for another reason, and another
// chat has a day with no file.
const isNamed = async (day: Readonly<Record<string, unknown>>, isOwn?: boolean): Promise<boolean> => {
  const chat: Omit<ChatRecord, 'days'> = { name: 'Budget', folder: 'Budget', kind: 'group', lastMessageAt: '' };
  const quiet = { '2026-09-08': { file: 'kb/Chats/Lunch/2026-09-08.md', hash: 'h', messages: 1 } };
  const days = { ...quiet, '2026-09-09': { file: 'kb/Chats/Budget/2026-09-09.md', hash: '', messages: 1, held: [CARD], ...day } };
  const state = serializeChatsState({ ...emptyChatsState(), ...NOTHING_TO_MEND, zone: 'UTC', chats: { c1: { ...chat, days }, c2: { ...chat, days: quiet } } });
  const repairs = createRepairs();
  const reader = { localMarkdown: async () => ok(''), localArchive: async () => ok([]) };
  const files = createFilesFake({ texts: { [STATE]: state, [CARD]: 'Yes.' } });
  await createMendSources({ files, logger: createLoggerFake(), reader, kbRoot: 'kb', repairs, ...(isOwn === undefined ? {} : { isOwn: async () => isOwn }) }).chats(STATE);
  return repairs.isNamed(CARD);
};

describe('the card of a saved mail in a day of a chat that waits', () => {
  it('is no repair when its file came and the card is as this version wrote it', async () => {
    expect(await isNamed(PULLED, true)).toBe(false);
  });

  it('is one while its file did not come, or when somebody changed the card, or nobody can tell', async () => {
    expect(await isNamed({}, true)).toBe(true);
    expect(await isNamed(PULLED, false)).toBe(true);
    expect(await isNamed(PULLED)).toBe(true);
  });
});
