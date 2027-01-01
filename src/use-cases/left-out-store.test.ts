import { expect, it } from 'bun:test';
import type { LeftOutEntry } from '../domain/left-out-mail.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFakeSeed } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createLeftOutStore, leftOutRule } from './left-out-store.ts';

const PATH = 'kb/.left-out.json';
const SENDER: LeftOutEntry = { kind: 'sender', address: 'wiki@contoso.com', since: '2027-01-01' };

const messageOf = async (seed: FilesFakeSeed): Promise<string> => {
  const held = await createLeftOutStore(createFilesFake(seed), 'kb').load();
  return held.ok ? 'read' : `${held.error.step} ${held.error.cause}: ${held.error.message}`;
};

it('nothing is left out while there is no file, and what was saved is read back', async () => {
  const store = createLeftOutStore(createFilesFake(), 'kb');

  expect(await store.load()).toStrictEqual({ ok: true, value: [] });
  expect(await store.save([SENDER])).toEqual({ ok: true, value: undefined });
  expect(await store.load()).toEqual({ ok: true, value: [SENDER] });
});

it('says why the list cannot be used, and the way out', async () => {
  expect(await messageOf({ texts: { [PATH]: '{' } })).toBe(
    `loadLeftOut damaged: ${PATH} cannot be used (it is no list). Put an earlier version of this file back. If you have none, delete the file and leave out your senders and conversations again.`
  );
  expect(await messageOf({ texts: { [PATH]: '{"version":9}' } })).toBe(
    `loadLeftOut newer: ${PATH} cannot be used (version 9). A newer version of ask-marcel-office-sync wrote it, and the file is good: update ask-marcel-office-sync.`
  );
  expect(await messageOf({ failReadWith: { kind: 'read-failed', path: PATH, message: 'busy' } })).toBe(
    `loadLeftOut read-failed: ${PATH} cannot be read (busy). Close each program that uses this file, then try again.`
  );
});

it('says that the list was not saved', async () => {
  const store = createLeftOutStore(createFilesFake({ failWriteWith: { kind: 'write-failed', path: PATH, message: 'disk full' } }), 'kb');

  expect(await store.save([])).toEqual({ ok: false, error: { step: 'saveLeftOut', cause: 'write-failed', message: `${PATH} will not write: disk full` } });
});

it('a run knows the list, or knows that it does not', async () => {
  const logger = createLoggerFake();

  expect(await leftOutRule({ load: async () => ({ ok: true, value: [SENDER] }) }, logger)).toEqual({ entries: [SENDER], isKnown: true });
  expect(logger.calls).toHaveLength(0);
  expect(await leftOutRule({ load: async () => ({ ok: false, error: { step: 's', cause: 'damaged', message: 'm' } }) }, logger)).toEqual({ entries: [], isKnown: false });
  expect(logger.calls).toEqual([{ level: 'warn', event: 'left-out.unread', meta: { cause: 'damaged' } }]);
});
