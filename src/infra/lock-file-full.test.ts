import { afterAll, afterEach, describe, expect, it, setSystemTime } from 'bun:test';
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createLockFileAt, createWriteNew } from './lock-file.ts';
import type { OpenNew } from './lock-file.ts';

const root = mkdtempSync(join(tmpdir(), 'contoso-full-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
afterEach(() => {
  setSystemTime();
});

const OLD = '{"pid":1}\n';
const LOCK = '.sync.lock';
// The files that give the right to delete the lock with the text OLD, and the one with no text.
const RIGHT = `${LOCK}.c43b77bc04c08c15`;
const RIGHT_OF_EMPTY = `${LOCK}.e3b0c44298fc1c14`;

const folderWith = (files: Readonly<Record<string, string>>, old: ReadonlyArray<string> = []): string => {
  const folder = mkdtempSync(join(root, 'kb-'));
  for (const [name, text] of Object.entries(files)) writeFileSync(join(folder, name), text);
  const before = new Date(Date.now() - 61_000);
  for (const name of old) utimesSync(join(folder, name), before, before);
  return folder;
};
const left = (folder: string): ReadonlyArray<string> => readdirSync(folder).toSorted((one, other) => one.localeCompare(other));
const messageOf = (done: Awaited<ReturnType<ReturnType<typeof createLockFileAt>['remove']>>): string => (done.ok ? 'done' : done.error.message);

// A disk that makes the file and refuses its text, in one of two ways. `then`: what happens before the refusal comes.
const refusing = (at: 'write' | 'close', then: (path: string) => void = () => undefined): OpenNew => {
  const opened: OpenNew = async (path) => {
    writeFileSync(path, '', { flag: 'wx' });
    const refuse = async (): Promise<void> => {
      then(path);
      throw new Error('ENOSPC: no space left on device');
    };
    return { ino: statSync(path).ino, write: at === 'write' ? refuse : async () => undefined, close: at === 'close' ? refuse : async () => undefined };
  };
  return opened;
};

describe('a lock on a full disk', () => {
  it.each(['write', 'close'] as const)('leaves no file with no text when the disk refuses the %s, and says why', async (at) => {
    const folder = folderWith({});
    const made = await createLockFileAt(join(folder, LOCK), createWriteNew(refusing(at))).create(OLD);

    expect(made.ok === false && made.error).toMatchObject({ kind: 'write-failed', message: expect.stringContaining('no space left') });
    expect(left(folder)).toStrictEqual([]);
  });

  it('leaves the old lock and no right to it when the disk refuses the right', async () => {
    const folder = folderWith({ [LOCK]: OLD });

    expect(messageOf(await createLockFileAt(join(folder, LOCK), createWriteNew(refusing('write'))).remove(OLD))).toContain('no space left');
    expect(left(folder)).toStrictEqual([LOCK]);
    expect(messageOf(await createLockFileAt(join(folder, LOCK)).remove(OLD))).toBe('done');
  });

  it('does not delete the lock that another run made at the same place', async () => {
    const folder = folderWith({});
    const another = refusing('write', (path) => {
      writeFileSync(path, OLD);
    });

    expect(
      (
        await createLockFileAt(
          join(folder, LOCK),
          createWriteNew(async (path) => ({ ...(await another(path)), ino: -1 }))
        ).create('{"pid":2}\n')
      ).ok
    ).toBe(false);
    expect(readFileSync(join(folder, LOCK), 'utf8')).toBe(OLD);
  });

  it('does not delete its file when the refusal came late: another run can have it now', async () => {
    const folder = folderWith({});
    const late = refusing('write', () => setSystemTime(Date.now() + 31_000));

    expect((await createLockFileAt(join(folder, LOCK), createWriteNew(late)).create(OLD)).ok).toBe(false);
    expect(left(folder)).toStrictEqual([LOCK]);
  });

  it('stays the lock of the run that made it when nothing is refused, and a second run does not get it', async () => {
    const lock = createLockFileAt(join(folderWith({}), LOCK), createWriteNew());

    expect(await lock.create(OLD)).toEqual({ ok: true, value: 'created' });
    expect(await lock.create('{"pid":2}\n')).toEqual({ ok: true, value: 'exists' });
    expect(await lock.read()).toEqual({ ok: true, value: OLD });
  });
});

describe('a right to delete that has no text', () => {
  it('stops nobody when a full disk left it long ago, beside a lock with no text, and the next run takes the lock', async () => {
    const empty = `${RIGHT_OF_EMPTY}.0`;
    const folder = folderWith({ [LOCK]: '', [empty]: '' }, [LOCK, empty]);
    const lock = createLockFileAt(join(folder, LOCK));

    expect(messageOf(await lock.remove('', 'here'))).toBe('done');
    expect(left(folder)).toStrictEqual([empty]);
    expect(await lock.create(OLD)).toEqual({ ok: true, value: 'created' });
  });

  it('is of a run that writes it now when it is young, and that run keeps it', async () => {
    const folder = folderWith({ [LOCK]: OLD, [`${RIGHT}.0`]: '' });

    expect(messageOf(await createLockFileAt(join(folder, LOCK)).remove(OLD))).toStartWith('another process takes it now');
    expect(left(folder)).toStrictEqual([LOCK, `${RIGHT}.0`]);
  });

  // The clock of a shared folder can be behind the one here: what is made now looks old.
  it('is of a run that writes it now when it only looks old and gets its text', async () => {
    const folder = folderWith({ [LOCK]: OLD, [`${RIGHT}.0`]: '' }, [`${RIGHT}.0`]);
    const removing = createLockFileAt(join(folder, LOCK)).remove(OLD);
    setTimeout(() => writeFileSync(join(folder, `${RIGHT}.0`), `${process.pid} `), 200);

    expect(messageOf(await removing)).toStartWith('another process takes it now');
    expect(left(folder)).toStrictEqual([LOCK, `${RIGHT}.0`]);
  });

  it('is of a run that made it again a moment ago when it only looked old, with no text yet', async () => {
    const folder = folderWith({ [LOCK]: OLD, [`${RIGHT}.0`]: '' }, [`${RIGHT}.0`]);
    const removing = createLockFileAt(join(folder, LOCK)).remove(OLD);
    setTimeout(() => utimesSync(join(folder, `${RIGHT}.0`), new Date(), new Date()), 200);

    expect(messageOf(await removing)).toStartWith('another process takes it now');
    expect(left(folder)).toStrictEqual([LOCK, `${RIGHT}.0`]);
  });

  it('is not used by a run that needed too long to write it, and the lock stays', async () => {
    const folder = folderWith({ [LOCK]: OLD });
    const lock = createLockFileAt(join(folder, LOCK), async (path, text) => {
      writeFileSync(path, text);
      setSystemTime(Date.now() + 31_000);
    });

    expect(messageOf(await lock.remove(OLD))).toBe('this computer slept or its disk did not answer. Run again');
    expect(left(folder)).toStrictEqual([LOCK, `${RIGHT}.0`]);
  });
});

describe('a lock with no text that looks old', () => {
  it('stays when its run writes the text now', async () => {
    const folder = folderWith({ [LOCK]: '' }, [LOCK]);
    const removing = createLockFileAt(join(folder, LOCK)).remove('');
    setTimeout(() => writeFileSync(join(folder, LOCK), OLD), 200);

    expect(messageOf(await removing)).toBe('another process has this lock now');
    expect(left(folder)).toStrictEqual([LOCK]);
    expect(readFileSync(join(folder, LOCK), 'utf8')).toBe(OLD);
  });

  it('stays when another run made a new one that has no text yet', async () => {
    const folder = folderWith({ [LOCK]: '' }, [LOCK]);
    const removing = createLockFileAt(join(folder, LOCK)).remove('');
    setTimeout(() => utimesSync(join(folder, LOCK), new Date(), new Date()), 200);

    expect(messageOf(await removing)).toBe('another process has this lock now');
    expect(left(folder)).toStrictEqual([LOCK]);
  });
});
