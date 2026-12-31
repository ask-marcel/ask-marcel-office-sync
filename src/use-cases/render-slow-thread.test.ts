import { expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import { threadIdOf } from '../domain/thread-id.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { conversationOf, createKeptDisk, createRunClock, slowly } from '../test-helpers/slow-conversation.ts';
import { createConvertAttachment } from './convert-attachment.ts';
import { createConvertFile } from './convert-file.ts';
import type { MessageText } from './ports/mail-reader.ts';
import { createRenderThread } from './render-thread.ts';
import type { RenderThread } from './render-thread.ts';

const rendering = (simple: ReadonlyArray<string>, library?: string): { readonly render: RenderThread; readonly written: Map<string, string> } => {
  const [disk, clock, logger, progress, drive] = [createKeptDisk(), createRunClock(), createLoggerFake(), createProgressFake(), createDriveReaderFake({})];
  const fake = slowly(createMailReaderFake({ conversations: { 'conv-big': conversationOf(3) } }), clock, () => 30);
  const reader = {
    ...fake,
    messageMarkdown: async (id: string) => {
      const body = await fake.messageMarkdown(id);
      return simple.includes(id) ? ok<MessageText>({ text: '> This message is not converted in full.\n\nWords of it', simple: 'its conversion took more than 60 seconds' }) : body;
    },
  };
  const { files } = disk;
  const base = { progress, reader, drive, files, logger, clock, sourceName: 'Mailbox', mailboxRoot: 'kb/Mailbox', timezone: 'Europe/Paris', library };
  const convertAttachment = createConvertAttachment({ reader, files, logger, unpackArchive: drive.localArchive, convertLocal: drive.localMarkdown });
  return { render: createRenderThread({ ...base, convertAttachment, convertFile: createConvertFile({ reader: drive, files, clock, logger, progress }) }), written: disk.written };
};

const input = {
  threadId: threadIdOf('big-000'),
  label: 'Page changed',
  conversationIds: ['conv-big'],
  root: 'big-000',
  folder: '',
  maxBytes: 1_000_000,
  linked: {},
  attachments: {},
};

it('a message with only its plain text is in the note, and one line of the run names the note, how many and why', async () => {
  const { render, written } = rendering(['big-001', 'big-002'], '1.2.1');

  const done = await render(input);

  const thread = done.ok && done.value.kind === 'rendered' ? done.value.thread : undefined;
  const file = thread?.record.file ?? '';
  const item = '2 of 3 messages, the first of 2026-12-18';
  expect(thread?.filesSkipped).toStrictEqual([
    { path: `${file}: ${item}`, reason: 'only the plain text is kept: its conversion took more than 60 seconds. It is tried again after a week', place: file, item },
  ]);
  expect(thread?.record.simple).toStrictEqual({ count: 2, day: '2026-12-20', library: '1.2.1' });
  const note = written.get(`kb/Mailbox/${file}`) ?? '';
  expect(note.split('Words of it')).toHaveLength(3);
  expect(note).toContain('body of big-000');
});

it('an installation that does not say the version of its library keeps an empty one, in the record and in what it keeps of a message', async () => {
  const { render, written } = rendering(['big-001']);

  const done = await render(input);

  expect(done.ok && done.value.kind === 'rendered' ? done.value.thread.record.simple : undefined).toStrictEqual({ count: 1, day: '2026-12-20', library: '' });
  const kept = [...written].filter(([path, text]) => path.endsWith('/.text.json') && text.includes('Words of it')).map(([, text]) => text.replaceAll(/\s/g, ''));
  expect(kept).toStrictEqual([expect.stringContaining('"library":""')]);
});

it('a conversation with every message converted has no such mark, and one with no time left writes no note', async () => {
  const { render } = rendering([]);
  const whole = await render(input);
  const stopped = rendering([]);
  const over = await stopped.render({ ...input, isOver: () => true });

  expect(whole.ok && whole.value.kind === 'rendered' ? [whole.value.thread.filesSkipped.length, 'simple' in whole.value.thread.record] : []).toStrictEqual([0, false]);
  expect(over).toStrictEqual(ok({ kind: 'unfinished', read: 1, total: 3 }));
  expect([...stopped.written.keys()].filter((path) => path.includes('/threads/'))).toHaveLength(0);
});
