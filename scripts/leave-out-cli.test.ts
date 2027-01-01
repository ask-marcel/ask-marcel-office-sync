import { afterAll, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyMailboxState, serializeMailboxState } from '../src/domain/mail-state.ts';
import { LOCK_FILE } from '../src/domain/store-lock.ts';

// The program itself. It makes no call to Microsoft 365, so it needs no sign-in.
const MAIN = join(import.meta.dir, '..', 'src', 'main.ts');
const TEST_LIMIT = 60_000;
const kb = mkdtempSync(join(tmpdir(), 'leave-out-'));

afterAll(() => rmSync(kb, { recursive: true, force: true }));

const leaveOut = (...args: ReadonlyArray<string>): readonly [number, string] => {
  const ran = Bun.spawnSync([process.execPath, MAIN, 'leave-out', ...args, '--out', kb], { stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' });
  return [ran.exitCode, ran.stdout.toString()];
};

it(
  'leaves out a sender and takes it back while an update holds the folder, and writes no other file',
  () => {
    mkdirSync(join(kb, 'Mailbox'));
    writeFileSync(join(kb, 'Mailbox', '.sync-state.json'), serializeMailboxState(emptyMailboxState()));
    writeFileSync(join(kb, LOCK_FILE), JSON.stringify({ pid: process.pid, started: '2026-12-02T08:59:00.000Z', command: 'update' }));

    expect(leaveOut('wiki@contoso.com')).toEqual([0, 'Left out: mail from wiki@contoso.com. The copy has no text of it. New mail of it is listed without its text.\n']);
    expect(JSON.parse(readFileSync(join(kb, '.left-out.json'), 'utf8'))).toMatchObject({ version: 1, left_out: [{ kind: 'sender', address: 'wiki@contoso.com' }] });
    expect(leaveOut()[1]).toMatch(/^mail from wiki@contoso\.com, since \d{4}-\d\d-\d\d: 0 mails without text\n$/);
    expect(leaveOut('dddddddddd')[0]).toBe(2);
    expect(leaveOut('--undo', 'wiki@contoso.com')[0]).toBe(0);
    expect(leaveOut()).toEqual([0, 'Nothing is left out.\n']);
    expect(readdirSync(kb).toSorted((a, b) => a.localeCompare(b))).toEqual(['.left-out.json', LOCK_FILE, 'Mailbox']);
  },
  TEST_LIMIT
);
