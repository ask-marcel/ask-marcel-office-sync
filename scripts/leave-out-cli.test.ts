import { afterAll, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { emptyMailboxState, serializeMailboxState } from '../src/domain/mail-state.ts';
import { LOCK_FILE } from '../src/domain/store-lock.ts';

// The program itself. It makes no call to Microsoft 365, so it needs no sign-in.
const MAIN = join(import.meta.dir, '..', 'src', 'main.ts');
const TEST_LIMIT = 60_000;
const root = mkdtempSync(join(tmpdir(), 'leave-out-'));

afterAll(() => rmSync(root, { recursive: true, force: true }));

const folderWithMailbox = (name: string): string => {
  const kb = join(root, name);
  mkdirSync(join(kb, 'Mailbox'), { recursive: true });
  writeFileSync(join(kb, 'Mailbox', '.sync-state.json'), serializeMailboxState(emptyMailboxState()));
  return kb;
};

const inOrder = (names: ReadonlyArray<string>): ReadonlyArray<string> => names.toSorted((a, b) => a.localeCompare(b));

const leaveOut = async (kb: string, ...args: ReadonlyArray<string>): Promise<readonly [number, string]> => {
  const ran = Bun.spawn([process.execPath, MAIN, 'leave-out', ...args, '--out', kb], { stdin: 'ignore', stdout: 'pipe', stderr: 'ignore' });
  const text = await new Response(ran.stdout).text();
  return [await ran.exited, text];
};

it(
  'leaves out a sender and takes it back while an update holds the folder, and writes no other file',
  async () => {
    const kb = folderWithMailbox('held');
    writeFileSync(join(kb, LOCK_FILE), JSON.stringify({ pid: process.pid, started: '2026-12-02T08:59:00.000Z', command: 'update' }));

    expect(await leaveOut(kb, 'wiki@contoso.com')).toEqual([0, 'Left out: mail from wiki@contoso.com. The copy has no text of it. New mail of it is listed without its text.\n']);
    expect(JSON.parse(readFileSync(join(kb, '.left-out.json'), 'utf8'))).toMatchObject({ version: 1, left_out: [{ kind: 'sender', address: 'wiki@contoso.com' }] });
    expect((await leaveOut(kb))[1]).toMatch(/^mail from wiki@contoso\.com, since \d{4}-\d\d-\d\d: 0 mails without text\n$/);
    expect((await leaveOut(kb, 'dddddddddd'))[0]).toBe(2);
    expect((await leaveOut(kb, '--undo', 'wiki@contoso.com'))[0]).toBe(0);
    expect(await leaveOut(kb)).toEqual([0, 'Nothing is left out.\n']);
    expect(inOrder(readdirSync(kb))).toEqual(['.left-out.json', LOCK_FILE, 'Mailbox']);
  },
  TEST_LIMIT
);

it(
  'keeps each entry of commands that start at the same moment, and leaves no lock',
  async () => {
    const kb = folderWithMailbox('together');
    const names = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `${name}@contoso.com`);
    const left = async (): Promise<ReadonlyArray<string>> => inOrder((await leaveOut(kb))[1].match(/[a-g]@contoso\.com/g) ?? []);

    const put = await Promise.all(names.map(async (name) => leaveOut(kb, name)));
    expect(put.map(([code]) => code)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(await left()).toEqual(names);

    const taken = await Promise.all([...names.slice(1).map(async (name) => leaveOut(kb, '--undo', name)), leaveOut(kb, 'g@contoso.com')]);
    expect(taken.map(([code]) => code)).toEqual([0, 0, 0, 0, 0, 0]);
    expect(await left()).toEqual(['a@contoso.com', 'g@contoso.com']);
    expect(inOrder(readdirSync(kb))).toEqual(['.left-out.json', 'Mailbox']);
  },
  TEST_LIMIT
);

it('makes no folder when it refuses', async () => {
  const kb = join(root, 'none');

  expect((await leaveOut(kb, 'wiki@contoso.com'))[0]).toBe(2);
  expect(readdirSync(root)).not.toContain('none');
});
