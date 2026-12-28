import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { withinKb } from './kb-bounds.ts';
import { writeThen } from './write-then.ts';

describe('a write after something', () => {
  it('waits for it on a disk that cannot do both at a time', async () => {
    const disk = createFilesFake();
    const ready = Promise.withResolvers<void>();
    const writes = [writeThen(disk, 'kb/a.md', 'a', ready.promise), writeThen(disk, 'kb/b.bin', new Uint8Array([1]), ready.promise)];
    await Bun.sleep(1);
    expect([disk.written.size, disk.binary.size]).toEqual([0, 0]);

    ready.resolve();
    await Promise.all(writes);

    expect([disk.written.get('kb/a.md'), disk.binary.get('kb/b.bin')]).toEqual(['a', new Uint8Array([1])]);
  });

  it('is handed to a disk that can, and never for a path out of the knowledge base', async () => {
    const handed: string[] = [];
    const disk = withinKb(
      {
        ...createFilesFake(),
        writeAfter: async (path) => {
          handed.push(path);
          return { ok: true, value: undefined };
        },
      },
      'kb'
    );
    expect((await writeThen(disk, 'kb/a.md', 'a', Promise.resolve())).ok).toBe(true);
    expect((await writeThen(disk, 'kb/../a.md', 'a', Promise.resolve())).ok).toBe(false);
    expect(handed).toEqual(['kb/a.md']);
  });
});
