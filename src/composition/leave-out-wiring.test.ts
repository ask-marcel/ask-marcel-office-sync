import { expect, it } from 'bun:test';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createChatReaderFake } from '../test-helpers/chat-reader-fake.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createDriveReaderFake } from '../test-helpers/drive-reader-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { LIST, SENDER, wikiMail } from '../test-helpers/left-out-world.ts';
import { createMailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import type { MailReaderFake } from '../test-helpers/mail-reader-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import { createPromptFake } from '../test-helpers/prompt-fake.ts';
import { serializeLeftOut } from '../domain/left-out-mail.ts';
import { readMessages } from '../use-cases/read-messages.ts';
import { buildDeps } from './build-deps.ts';
import { readConfig } from './config.ts';

const mailOf = (): MailReaderFake =>
  createMailReaderFake({
    folders: [{ id: 'inbox', name: 'Inbox', childCount: 0, itemCount: 1 }],
    pages: [{ messages: [wikiMail('m1')], skipped: 0, deltaLink: 'next' }],
    conversations: { 'conv-1': [wikiMail('m1')] },
  });

const config = readConfig({ env: {}, interactive: false, timezone: '', machineTimezone: 'UTC' });

it('the mailbox of the program follows the list, and a mail that the person asks for has its whole text', async () => {
  const [mail, files] = [mailOf(), createFilesFake({ texts: { [LIST]: serializeLeftOut([SENDER]) } })];
  const common = { files, mail, logger: createLoggerFake(), prompt: createPromptFake(), reader: createDriveReaderFake(), calendar: createCalendarReaderFake() };
  const deps = buildDeps(config, { ...common, chat: createChatReaderFake(), clock: createClockFake() });

  await deps.runSync({ command: 'sync', mailbox: true, driveIds: [], maxBytes: 1000, concurrency: 1, dryRun: false, assumeYes: true });
  expect(mail.calls).toContain('conversation:conv-1');
  expect(mail.calls).not.toContain('body:m1');

  const got = await deps.getOne({ target: { kind: 'mail', id: 'm1' }, maxBytes: 1000 });
  expect(files.written.get(got.ok ? got.value.path : '')).toContain('body of m1');
});

it('what an earlier run read of a slow conversation goes, when no mail of it gets its text', async () => {
  const gone: string[] = [];
  const folder = 'kb/Mailbox/.unfinished/t1';
  const deps = {
    reader: mailOf(),
    files: createFilesFake({ directories: { [folder]: ['one', 'two'] } }),
    clock: createClockFake(),
    logger: createLoggerFake(),
    progress: createProgressFake(),
    mailboxRoot: 'kb/Mailbox',
    forget: async (path: string) => {
      gone.push(path);
      return { ok: true as const, value: undefined };
    },
  };

  expect(await readMessages(deps, { threadId: 't1', label: 'x' }, [])).toMatchObject({ ok: true, value: { kind: 'read', parts: [] } });
  expect(gone).toEqual([`${folder}/one`, `${folder}/two`]);
});
