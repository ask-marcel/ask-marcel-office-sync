import { describe, expect, it } from 'bun:test';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import type { MailReaderError } from './ports/mail-reader.ts';
import { serializeMailboxState, withPending } from '../domain/mail-state.ts';
import { SENDER, STATE, createLeftOutWorld, wikiMail } from '../test-helpers/left-out-world.ts';
import type { World } from '../test-helpers/left-out-world.ts';

const m1 = wikiMail('m1');
const other = wikiMail('m4', { conversationId: 'conv-2', from: { name: 'Jane', address: 'jane@contoso.com' } });
const REFUSED: MailReaderError = { kind: 'permanent', message: 'no' };

const listedOnce = async (): Promise<World> => {
  const world = createLeftOutWorld();
  world.leaveOut(SENDER);
  await world.sync([m1], [m1]);
  return world;
};

const threadOf = (world: World): string => Object.keys(world.state().threads)[0] ?? '';

const written = (asked: ReadonlyArray<string>): ReadonlyArray<string> => asked.filter((call) => call.startsWith('body:'));

describe('what is not left out any more', () => {
  it('gets the text that is missing in the next run, one time, after the new mail, and gives no row of a change for it', async () => {
    const world = await listedOnce();
    world.leaveOut();

    const first = await world.sync([m1, other], [other]);
    const second = await world.sync([m1, other], []);

    expect(written(first.asked)).toEqual(['body:m4', 'body:m1']);
    expect(first.changes.map(({ newMessageIds }) => newMessageIds)).toEqual([['m4']]);
    expect(written(second.asked)).toStrictEqual([]);
    expect(Object.values(world.state().threads).flatMap(({ messages = [] }) => messages.map(({ preview }) => preview))).toEqual(['Opening of m1', 'Opening of m4']);
  });

  it('comes after the conversations that wait in the queue already, and after the new ones', async () => {
    const world = await listedOnce();
    await world.sync([m1, other], [other]);
    const late = wikiMail('m5', { conversationId: 'conv-3' });
    const waits = Object.entries(world.state().threads).flatMap(([threadId, { conversationIds }]) => (conversationIds.includes('conv-2') ? [threadId] : []));
    world.files.written.set(STATE, serializeMailboxState(withPending(world.state(), waits)));
    world.leaveOut();

    expect(written((await world.sync([m1, other, late], [late])).asked)).toEqual(['body:m5', 'body:m4', 'body:m1']);
  });

  it('comes one time for a conversation that has a new mail too', async () => {
    const world = await listedOnce();
    world.leaveOut();
    const m2 = wikiMail('m2');

    expect(written((await world.sync([m1, m2, other], [m2, other])).asked).toSorted((a, b) => a.localeCompare(b))).toEqual(['body:m1', 'body:m2', 'body:m4']);
  });

  it('stays without text while something else leaves it out', async () => {
    const world = await listedOnce();
    const conversation: LeftOutEntry = { kind: 'conversation', threadId: threadOf(world), subject: '', since: '' };
    world.leaveOut(conversation);

    expect((await world.sync([m1], [])).asked).not.toContain('conversation:conv-1');
  });

  it('is given up after three tries, as each other conversation is', async () => {
    const world = await listedOnce();
    world.leaveOut();
    const tries = [];

    for (let run = 1; run <= 5; run += 1) tries.push(written((await world.sync([m1], [], { failMessages: { m1: REFUSED } })).asked).length);

    expect(tries).toEqual([1, 1, 1, 0, 0]);
    expect(world.state().retry[threadOf(world)]?.attempts).toBe(3);
  });
});
