import { describe, expect, it } from 'bun:test';
import type { MailMessage } from '../domain/mail-message.ts';
import { err, ok } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import type { MailReaderSeed } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { conversationOf, createKeptDisk, createRunClock } from '../test-helpers/slow-conversation.ts';
import type { KeptDisk, RunClock } from '../test-helpers/slow-conversation.ts';
import type { MessageText } from './ports/mail-reader.ts';
import { unfinishedReason } from '../domain/waiting-reason.ts';
import { isDueAgain, readMessages } from './read-messages.ts';
import type { ReadMessages } from './read-messages.ts';

const MAILS = conversationOf(4);
const LINK = 'See https://tenant.sharepoint.com/sites/team/Rapport.docx';
const FILE = { itemId: 'i1', driveId: 'd1', name: 'Rapport.docx', url: 'https://tenant.sharepoint.com/sites/team/Rapport.docx' };

type Given = {
  readonly disk?: KeptDisk;
  readonly mails?: ReadonlyArray<MailMessage>;
  readonly seconds?: number;
  readonly clock?: RunClock;
  // The time of the conversation is over after so many seconds.
  readonly budget?: number;
  readonly simple?: ReadonlyArray<string>;
  readonly reader?: MailReaderSeed;
  readonly library?: string;
};

type Ran = {
  readonly result: Awaited<ReturnType<typeof readMessages>>;
  readonly asked: ReadonlyArray<string>;
  readonly disk: KeptDisk;
  readonly clock: RunClock;
  readonly said: ReadonlyArray<string>;
};

const read = async ({
  disk = createKeptDisk(),
  mails = MAILS,
  seconds = 10,
  clock = createRunClock(),
  budget,
  simple = [],
  library = '1.0.0',
  reader: seed,
}: Given): Promise<Ran> => {
  const fake = createMailReaderFake(seed);
  const progress = createProgressFake();
  const reader = {
    ...fake,
    messageMarkdown: async (id: string) => {
      clock.pass(seconds);
      const body = await fake.messageMarkdown(id);
      if (!simple.includes(id)) return body;
      return ok<MessageText>({ text: `plain ${id}`, simple: 'too slow' });
    },
  };
  const until = clock.now() + (budget ?? 0) * 1000;
  const deps = { reader, files: disk.files, clock, logger: createLoggerFake(), progress, mailboxRoot: 'kb/Mailbox', forget: disk.remove, library };
  const result = await readMessages(deps, { threadId: 't1', label: 'Page changed', ...(budget === undefined ? {} : { isOver: () => clock.now() >= until }) }, mails);
  return { result, asked: fake.calls, disk, clock, said: progress.details.map(({ label, what }) => `${label}: ${what}`) };
};

const partsOf = (given: ReadMessages | undefined): ReadonlyArray<string> => (given?.kind === 'read' ? given.parts.map(({ body }) => body) : []);
const readOf = ({ result }: Pick<Ran, 'result'>): ReadMessages | undefined => (result.ok ? result.value : undefined);
const bodies = ({ asked }: Pick<Ran, 'asked'>): ReadonlyArray<string> => asked.filter((call) => call.startsWith('body')).map((call) => call.slice(-3));

describe('a conversation that is read fast', () => {
  it('keeps nothing on the disk, and says nothing of its messages', async () => {
    const ran = await read({ seconds: 4 });

    expect(partsOf(readOf(ran))).toStrictEqual(MAILS.map(({ id }) => `body of ${id}`));
    expect([ran.disk.written.size, ran.said.length]).toStrictEqual([0, 0]);
    expect(ran.asked.some((call) => call.startsWith('attachments'))).toBe(false);
  });
});

describe('a conversation that takes long', () => {
  it('keeps every message from the twentieth second on, those before too, and says where it is', async () => {
    const ran = await read({});

    expect([...ran.disk.written.keys()].filter((path) => path.endsWith('/.text.json'))).toHaveLength(4);
    expect(ran.said).toStrictEqual([
      'Page changed: reading message 3 of 4',
      'Page changed: reading message 4 of 4',
      ...[1, 2, 3, 4].map((at) => `Page changed: looking for the files of message ${at} of 4`),
    ]);
  });

  it('says where it is from the first message on when it has twenty or more', async () => {
    const [many, fewer] = [await read({ seconds: 0, mails: conversationOf(20) }), await read({ seconds: 0, mails: conversationOf(19) })];

    expect([many.said.length, many.said[0], fewer.said.length]).toStrictEqual([20, 'Page changed: reading message 1 of 20', 0]);
  });

  it('stops when its time is over, and the next run reads only the rest', async () => {
    const first = await read({ budget: 15 });
    const second = await read({ disk: first.disk, budget: 1 });
    const third = await read({ disk: first.disk, budget: 100 });

    expect(readOf(first)).toStrictEqual({ kind: 'unfinished', read: 2, total: 4 });
    // One at least in each run, also when its time is short.
    expect(readOf(second)).toStrictEqual({ kind: 'unfinished', read: 3, total: 4 });
    expect([bodies(first), bodies(second), bodies(third)]).toStrictEqual([['000', '001'], ['002'], ['003']]);
    expect(partsOf(readOf(third))).toStrictEqual(MAILS.map(({ id }) => `body of ${id}`));
  });

  it('that Microsoft refuses in the middle gives the refusal, and keeps what it kept', async () => {
    const refusal = { kind: 'throttled', message: 'busy' } as const;
    const refused = await read({ reader: { failMessages: { 'big-003': refusal } } });

    expect(refused.result).toStrictEqual(err(refusal));
    expect(bodies(await read({ disk: refused.disk }))).toStrictEqual(['003']);
  });

  it('asks for what a message carries one time in its life, and for the links again when one was refused', async () => {
    const reader = {
      bodies: { 'big-000': LINK, 'big-001': LINK },
      links: { 'big-000': [FILE] },
      unopened: { 'big-001': [{ name: 'x', error: { kind: 'throttled', message: 'busy' } as const }] },
    };
    const first = await read({ reader });
    const again = await read({ disk: first.disk, reader });
    const kept = readOf(again);
    const links = kept?.kind === 'read' ? await kept.reader.sharepointLinks('big-000') : undefined;

    const carried = (calls: ReadonlyArray<string>): ReadonlyArray<string> => calls.filter((call) => !call.startsWith('body'));
    expect(carried(first.asked)).toStrictEqual(['attachments:big-000', 'links:big-000', 'attachments:big-001', 'links:big-001', 'attachments:big-002', 'attachments:big-003']);
    expect(carried(again.asked)).toStrictEqual(['links:big-001']);
    expect(links).toStrictEqual(ok([FILE]));
  });

  it('looks for no files of a draft, and never keeps what a draft carries', async () => {
    const mails = MAILS.map((mail, at) => (at === 1 ? { ...mail, isDraft: true } : mail));
    const ran = await read({ mails });
    const result = readOf(ran);
    if (result?.kind === 'read') for (const id of ['big-001', 'big-001', 'big-000']) await result.reader.attachments(id);

    expect(ran.said.filter((line) => line.includes('looking'))).toStrictEqual([1, 3, 4].map((at) => `Page changed: looking for the files of message ${at} of 4`));
    expect(ran.asked.filter((call) => call.startsWith('attachments'))).toStrictEqual(['000', '002', '003', '001', '001'].map((at) => `attachments:big-${at}`));
  });

  it('looks for the files again only of a message whose links are not known', async () => {
    const reader = {
      bodies: { 'big-000': LINK, 'big-001': LINK },
      links: { 'big-000': [FILE] },
      unopened: { 'big-001': [{ name: 'x', error: { kind: 'throttled', message: 'busy' } as const }] },
    };
    const { disk } = await read({ reader });
    const again = await read({ disk, reader });

    expect(again.said).toStrictEqual(['Page changed: looking for the files of message 2 of 4']);
  });

  it('asks again for a list that Microsoft refused', async () => {
    const { disk } = await read({ reader: { failAttachmentList: { kind: 'throttled', message: 'busy' } } });

    expect((await read({ disk })).asked).toStrictEqual(MAILS.map(({ id }) => `attachments:${id}`));
  });

  it('stops also between the lists of what its messages carry, and the note waits for them', async () => {
    const { disk } = await read({});
    for (const path of [...disk.written.keys()].filter((one) => one.endsWith('/.files.json'))) disk.written.delete(path);

    expect(readOf(await read({ disk, budget: 0 }))).toStrictEqual({ kind: 'unfinished', read: 4, total: 4 });
  });

  it('never keeps a draft, and lets go of a message that is gone', async () => {
    const mails = MAILS.map((mail, at) => (at === 1 ? { ...mail, isDraft: true } : mail));
    const first = await read({ mails });
    const again = await read({ disk: first.disk, mails: mails.slice(0, 2) });

    expect(bodies(again)).toStrictEqual(['001']);
    expect([...first.disk.written.keys()]).toHaveLength(2);
  });
});

describe('a message with only its plain text', () => {
  const simple = ['big-000', 'big-001'];

  it('is named with the reason, and kept so', async () => {
    const first = readOf(await read({ simple }));

    expect(partsOf(first)).toStrictEqual(['plain big-000', 'plain big-001', 'body of big-002', 'body of big-003']);
    expect(first?.kind === 'read' ? first.simple.map(({ message, why }) => [message.id, why]) : []).toStrictEqual([
      ['big-000', 'too slow'],
      ['big-001', 'too slow'],
    ]);
  });

  it('is tried again after a week, or at once with another library, and the others like it only when the first one is converted', async () => {
    const { disk, clock } = await read({ simple });
    const later = await read({ disk, clock, simple });
    clock.pass(8 * 86_400);
    const inVain = await read({ disk, clock, simple });
    const nextDay = await read({ disk, clock, simple });
    const converted = await read({ disk, clock, library: '1.1.0' });

    expect([bodies(later), bodies(inVain), bodies(nextDay), bodies(converted)]).toStrictEqual([[], ['000'], [], ['000', '001']]);
    expect(readOf(converted)?.kind === 'read' ? partsOf(readOf(converted)) : []).toStrictEqual(MAILS.map(({ id }) => `body of ${id}`));
  });

  it('is due on the seventh day and not before', () => {
    const mark = { day: '2026-12-01', library: '1.0.0' };

    expect([isDueAgain(mark, '2026-12-07T23:59:59Z', '1.0.0'), isDueAgain(mark, '2026-12-08T00:00:00Z', '1.0.0'), isDueAgain(mark, '2026-12-01T00:00:00Z', '1.0.1')]).toStrictEqual(
      [false, true, true]
    );
  });
});

it('a conversation that is not read to its end says how far it came', () => {
  expect(unfinishedReason(12, 275)).toBe('12 of 275 messages are read, and its note is not written yet, because its time in this run was over: the next run goes on from there');
});
