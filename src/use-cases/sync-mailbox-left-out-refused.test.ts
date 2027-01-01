import { describe, expect, it } from 'bun:test';
import { LEFT_OUT_PREVIEW } from '../domain/message-record.ts';
import { SENDER, createLeftOutWorld, wikiMail } from '../test-helpers/left-out-world.ts';
import type { World } from '../test-helpers/left-out-world.ts';
import type { MailReaderError } from './ports/mail-reader.ts';

const from = { name: 'Jane', address: 'jane@contoso.com' };
const jane = wikiMail('m1', { from });
const [m2, m3] = [wikiMail('m2'), wikiMail('m3')];
const REFUSED: MailReaderError = { kind: 'permanent', message: 'no' };
const refusing = { failMessages: { m1: REFUSED } };

const rows = (world: World): ReadonlyArray<Record<string, unknown>> =>
  (world.files.written.get('kb/Mailbox/_meta/messages.jsonl') ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line));

// A conversation with the text of Jane in the copy, and the sender left out after that.
const copied = async (): Promise<World> => {
  const world = createLeftOutWorld();
  await world.sync([jane], [jane]);
  world.leaveOut(SENDER);
  return world;
};

describe('a new mail that is left out, in a conversation of which Microsoft 365 refuses an older text', () => {
  it('is listed all the same in the first run, and the note with the older text stays as it is', async () => {
    const world = await copied();
    const note = world.note();

    const { run, changes } = await world.sync([jane, m2], [m2], refusing);

    expect(run).toMatchObject({ ok: true, value: { summary: { failed: 1 }, notes: { failed: [{ reason: 'no' }] } } });
    expect(changes).toMatchObject([{ kind: 'updated', what: ['new_message'], newMessageIds: ['m2'], leftOutMessageIds: ['m2'], removedMessageIds: [] }]);
    expect(rows(world).find((row) => row['message_id'] === 'm2')).toMatchObject({ left_out: true, subject: 'Page m2 changed', utc: m2.received, folder: 'Inbox' });
    expect(rows(world).find((row) => row['message_id'] === 'm1')).toMatchObject({ preview: 'Opening of m1' });
    expect(world.note()).toBe(note);
    expect(world.note()).toContain('body of m1');
  });

  it('is told one time, also after the last try, and is in the note once the text can be read', async () => {
    const world = await copied();
    const told = [];

    for (let run = 1; run <= 4; run += 1) told.push((await world.sync([jane, m2], run === 1 ? [m2] : [], refusing)).changes.length);
    const last = await world.sync([jane, m2, m3], [m3]);

    expect(told).toEqual([1, 0, 0, 0]);
    expect(last.changes.map(({ newMessageIds }) => newMessageIds)).toEqual([['m3']]);
    expect(['body of m1', 'Subject: Page m2', 'Subject: Page m3'].map((text) => world.note().includes(text))).toEqual([true, true, true]);
  });

  it('a conversation in which nothing is left out gives no row, as before', async () => {
    const world = await copied();
    world.leaveOut();

    const { changes } = await world.sync([jane, m2], [m2], refusing);

    expect(changes).toStrictEqual([]);
    expect(rows(world)).toHaveLength(1);
  });

  it('a conversation that is not in the copy yet has no note to list it with: the report names the conversation', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);

    const { run, changes } = await world.sync([jane, m2], [jane, m2], refusing);

    expect(run).toMatchObject({ ok: true, value: { summary: { failed: 1 } } });
    expect([changes.length, rows(world).length]).toEqual([0, 0]);
  });
});

describe('the record of a conversation with mails of both kinds', () => {
  it('has them in the order of their time, so the last one is the newest', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);
    const reply = wikiMail('m4', { from, folderId: 'sent' });

    const { changes } = await world.sync([reply, m2], [m2, reply]);

    expect(Object.values(world.state().threads)[0]?.messageIds).toEqual(['m2', 'm4']);
    expect(Object.values(world.state().threads)[0]?.messages?.map(({ id }) => id)).toEqual(['m2', 'm4']);
    expect(changes).toMatchObject([{ newMessageIds: ['m2', 'm4'], leftOutMessageIds: ['m2'] }]);
  });

  it('a mail whose first words are those of a mail left out is no such mail', async () => {
    const world = createLeftOutWorld();

    const { asked, changes } = await world.sync([{ ...jane, preview: LEFT_OUT_PREVIEW }], [{ ...jane, preview: LEFT_OUT_PREVIEW }]);

    expect(asked).toContain('body:m1');
    expect(changes[0]).not.toHaveProperty('leftOutMessageIds');
    expect(rows(world)[0]).toMatchObject({ preview: '', quoted_words: 0 });
    expect(rows(world)[0]).not.toHaveProperty('left_out');
    expect((await world.sync([jane], [])).asked).not.toContain('body:m1');
  });
});
