import { expect, it } from 'bun:test';
import { contentHash } from '../domain/content-hash.ts';
import { isNewNotePath } from '../domain/new-notes.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createKeptDisk } from '../test-helpers/slow-conversation.ts';
import { forgetSlowThreads, openKeptMessages, slowThreads, unfinishedFolder } from './kept-messages.ts';

const FOLDER = unfinishedFolder('kb/Mailbox', 'thread-1');
const nameOf = (messageId: string, what: string): string => `${FOLDER}/${contentHash(new TextEncoder().encode(messageId)).slice(0, 32)}/.${what}.json`;
const logger = createLoggerFake();
const FILES = { attachments: [{ id: 'a1', name: 'plan.pdf', size: 5, kind: 'file' as const, contentId: '', isInline: false, contentType: 'application/pdf' }] };

it('what one run kept of a message is there for the next one, in a folder with no name of the message', async () => {
  const { files, written } = createKeptDisk();
  const first = await openKeptMessages({ files, logger }, FOLDER);
  expect(first.isSlow()).toBe(false);
  await first.keepText('AAMk/1', { text: 'Hello' });
  await first.keepFiles('AAMk/1', FILES);
  expect(first.isSlow()).toBe(true);

  const next = await openKeptMessages({ files, logger }, FOLDER);

  expect([...written.keys()]).toStrictEqual([nameOf('AAMk/1', 'text'), nameOf('AAMk/1', 'files')]);
  expect(FOLDER).toBe('kb/Mailbox/.unfinished/thread-1');
  expect(next.isSlow()).toBe(true);
  expect(await next.textOf('AAMk/1')).toStrictEqual({ text: 'Hello' });
  expect(await next.filesOf('AAMk/1')).toStrictEqual(FILES);
  expect([await next.textOf('AAMk/2'), await next.filesOf('AAMk/2')]).toStrictEqual([undefined, undefined]);
});

it('a later run does not take what is kept for a note that a stopped run left behind', async () => {
  const { files, written } = createKeptDisk();
  const kept = await openKeptMessages({ files, logger }, FOLDER);
  await kept.keepText('m1', { text: 'Hello' });
  await kept.keepFiles('m1', FILES);

  expect([...written.keys()].map((path) => isNewNotePath(path.slice('kb/'.length)))).toStrictEqual([false, false]);
  expect(isNewNotePath('Mailbox/threads/budget/note.json')).toBe(true);
});

it('a file that is cut, or that holds something else, counts as none', async () => {
  const bad = ['{"text":"Hel', '[]', 'null', '{"text":5}', '{"text":"a","simple":"no"}'];
  const badFiles = ['{"attachments":[', '{"links":[]}', '{"attachments":[],"links":"no"}', 'null'];
  const texts = Object.fromEntries([...bad.map((text, at) => [nameOf(`t${at}`, 'text'), text]), ...badFiles.map((text, at) => [nameOf(`f${at}`, 'files'), text])]);
  const { files } = createKeptDisk(texts);
  const kept = await openKeptMessages({ files, logger }, FOLDER);

  expect(await Promise.all(bad.map(async (_, at) => kept.textOf(`t${at}`)))).toStrictEqual(bad.map(() => undefined));
  expect(await Promise.all(badFiles.map(async (_, at) => kept.filesOf(`f${at}`)))).toStrictEqual(badFiles.map(() => undefined));
});

it('a disk that refuses the write or the read costs only the read of the message again', async () => {
  const refusing = createFilesFake({ failWriteWith: { kind: 'write-failed', path: 'a', message: 'full' } });
  const own = createLoggerFake();
  const kept = await openKeptMessages({ files: refusing, logger: own }, FOLDER);
  await kept.keepText('m1', { text: 'Hello' });

  expect(kept.isSlow()).toBe(false);
  expect(own.calls).toStrictEqual([{ level: 'warn', event: 'message.unkept', meta: { cause: 'write-failed' } }]);

  const { files } = createKeptDisk({ [nameOf('m1', 'text')]: '{"text":"Hello"}' });
  const unread = await openKeptMessages({ files: { ...files, readText: refusing.readText }, logger }, FOLDER);
  expect(await unread.textOf('m1')).toBeUndefined();
});

it('lets go of the messages that the conversation does not hold any more, and of a conversation that is gone', async () => {
  const other = unfinishedFolder('kb/Mailbox', 'thread-2');
  const { files, written, remove } = createKeptDisk({
    [nameOf('m1', 'text')]: '{}',
    [nameOf('m1', 'files')]: '{}',
    [nameOf('m2', 'text')]: '{}',
    [`${other}/a/.text.json`]: '{}',
    'kb/Mailbox/index.md': 'x',
  });
  const deps = { files, logger, forget: remove };

  await (await openKeptMessages(deps, FOLDER)).onlyFor(['m1']);
  expect([...written.keys()]).toStrictEqual([nameOf('m1', 'text'), nameOf('m1', 'files'), `${other}/a/.text.json`, 'kb/Mailbox/index.md']);
  expect([...(await slowThreads(files, 'kb/Mailbox'))]).toStrictEqual(['thread-1', 'thread-2']);

  await forgetSlowThreads(deps, 'kb/Mailbox', (threadId) => threadId === 'thread-1');
  expect([...written.keys()]).toStrictEqual([nameOf('m1', 'text'), nameOf('m1', 'files'), 'kb/Mailbox/index.md']);
});

it('with nothing that can delete, all stays, and a copy with no such folder has no slow conversation', async () => {
  const { files, written } = createKeptDisk({ [nameOf('m1', 'text')]: '{}' });
  await (await openKeptMessages({ files, logger }, FOLDER)).onlyFor([]);
  await forgetSlowThreads({ files, logger }, 'kb/Mailbox', () => false);

  expect(written.size).toBe(1);
  expect((await slowThreads(createFilesFake(), 'kb/Mailbox')).size).toBe(0);
});
