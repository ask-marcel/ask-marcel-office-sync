import { expect, it } from 'bun:test';
import { bodyLimitMs, withStoppableBodies } from './build-deps.ts';
import { createMarcelCall } from '../infra/drive-reader-marcel.ts';
import type { MarcelCommand } from '../infra/drive-reader-marcel.ts';
import { createGroupReaderFromCall } from '../infra/group-reader-marcel.ts';
import { createMailReaderFromCall } from '../infra/mail-reader-marcel.ts';

const answering = (value: unknown): MarcelCommand => ({ execute: async () => ({ ok: true, value }) });

const callOf = (value: unknown): ReturnType<typeof createMarcelCall> =>
  createMarcelCall({ graph: {}, fs: {}, commands: { 'convert-mail-to-markdown': answering(value), 'convert-group-post-to-markdown': answering(value) } });

const readers = (value: unknown): ReadonlyArray<Promise<unknown>> => [
  createMailReaderFromCall(callOf(value)).messageMarkdown('m1'),
  createGroupReaderFromCall(callOf(value)).messageMarkdown('group|thread|post'),
];

it('a mail and a post that got only their plain text say why', async () => {
  const simple = { ok: true, value: { text: 'Words', simple: 'it took too long' } };

  expect(await Promise.all(readers({ text: 'Words', simplified: true, reason: 'it took too long' }))).toStrictEqual([simple, simple]);
});

it('the library can say it with no reason, and a converted message is only its text', async () => {
  const simple = { ok: true, value: { text: 'Words', simple: 'the Office tool gives only its plain text' } };

  expect(await Promise.all(readers({ text: 'Words', simplified: true }))).toStrictEqual([simple, simple]);
  expect(await Promise.all(readers({ text: 'Words', simplified: false, reason: 'no' }))).toStrictEqual([
    { ok: true, value: 'Words' },
    { ok: true, value: 'Words' },
  ]);
  expect(await Promise.all(readers(undefined))).toStrictEqual([
    { ok: true, value: '' },
    { ok: true, value: '' },
  ]);
});

it('a mail, a post of a group and a post of a team are converted where the run can stop it, and nothing else is', () => {
  const [own, stopped] = [answering('own'), answering('stopped')];
  const names = ['convert-mail-to-markdown', 'convert-group-post-to-markdown', 'convert-team-channel-message-to-markdown', 'get-mail-message'];

  const wrapped = withStoppableBodies({ ...Object.fromEntries(names.map((name) => [name, own])), none: undefined }, { stoppable: () => stopped });

  expect(names.map((name) => wrapped[name])).toStrictEqual([stopped, stopped, stopped, own]);
  expect(wrapped['none']).toBeUndefined();
});

it('one message has a minute at most, and less when a file has less or when the run is short', () => {
  expect([
    bodyLimitMs({ convertTimeoutSeconds: 120 }),
    bodyLimitMs({ convertTimeoutSeconds: 30 }),
    bodyLimitMs({ convertTimeoutSeconds: 120, timeLimitMs: 24 * 60_000 }),
    bodyLimitMs({ convertTimeoutSeconds: 120, timeLimitMs: 60_000 }),
  ]).toStrictEqual([60_000, 30_000, 60_000, 6000]);
});
