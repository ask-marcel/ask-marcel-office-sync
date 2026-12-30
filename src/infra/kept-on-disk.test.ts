import { afterAll, expect, it } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ok } from '../domain/result.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { forgetSlowThreads, openKeptMessages, slowThreads, unfinishedFolder } from '../use-cases/kept-messages.ts';
import type { RemoveFolder } from '../use-cases/ports/files.ts';
import { createBunFiles } from './files-bun.ts';

// What a run keeps is worth something only when the next one finds it on the real disk, whatever a disk in memory lists.
const root = mkdtempSync(join(tmpdir(), 'ask-marcel-office-sync-kept-')).replaceAll('\\', '/');
afterAll(() => rmSync(root, { recursive: true, force: true }));

it('the messages that one run kept on the disk are there for the next one, and go when they are let go', async () => {
  const folder = unfinishedFolder(root, 'thread-1');
  const forget: RemoveFolder = async (path) => {
    rmSync(path, { recursive: true, force: true });
    return ok(undefined);
  };
  const deps = { files: createBunFiles(), logger: createLoggerFake(), forget };
  const first = await openKeptMessages(deps, folder);
  await first.keepText('m1', { text: 'Hello' });
  await first.keepText('m2', { text: 'Gone' });
  await first.keepFiles('m1', { attachments: [] });

  const next = await openKeptMessages(deps, folder);

  expect(next.isSlow()).toBe(true);
  expect(await next.textOf('m1')).toStrictEqual({ text: 'Hello' });
  expect(await next.filesOf('m1')).toStrictEqual({ attachments: [] });

  await next.onlyFor(['m1']);
  const last = await openKeptMessages(deps, folder);
  expect([await last.textOf('m1'), await last.textOf('m2')]).toStrictEqual([{ text: 'Hello' }, undefined]);

  await forgetSlowThreads(deps, root, () => false);
  expect((await slowThreads(deps.files, root)).size).toBe(0);
});
