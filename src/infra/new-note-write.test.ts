import { afterAll, describe, expect, it } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDisk } from './disk.ts';
import { appendSafelyAt } from './files-bun.ts';

const root = mkdtempSync(join(tmpdir(), 'contoso-new-note-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const looking = async (): Promise<void> => undefined;

describe('a write that waits for something', () => {
  for (const content of ['new', new TextEncoder().encode('new')]) {
    it(`has its file at the place only after that: ${typeof content}`, async () => {
      const kb = mkdtempSync(join(root, 'kb-'));
      const ready = Promise.withResolvers<void>();
      const write = createDisk(looking, kb).files.writeAfter?.(join(kb, 'note.md'), content, ready.promise);
      // Its hidden file is made meanwhile.
      while (readdirSync(kb).length === 0) await Bun.sleep(1);
      await Bun.sleep(20);
      expect(existsSync(join(kb, 'note.md'))).toBe(false);

      ready.resolve();

      expect(await write).toEqual({ ok: true, value: undefined });
      expect(readdirSync(kb)).toEqual(['note.md']);
      expect(readFileSync(join(kb, 'note.md'), 'utf8')).toBe('new');
    });
  }

  it('makes no file when that fails', async () => {
    const kb = mkdtempSync(join(root, 'kb-'));
    const written = await createDisk(looking, kb).files.writeAfter?.(join(kb, 'note.md'), 'new', Promise.reject(new Error('stopped')));
    expect(written?.ok).toBe(false);
    expect(readdirSync(kb)).toStrictEqual([]);
  });
});

describe('a line that is safely on the disk', () => {
  it('goes after the lines that are there, and makes the folder', async () => {
    const kb = join(mkdtempSync(join(root, 'kb-')), 'kb');
    const path = join(kb, 'list.jsonl');
    const { appendSafely } = createDisk(looking, kb);
    expect(await appendSafely(path, 'a\n')).toEqual({ ok: true, value: undefined });
    expect(await appendSafely(path, 'b\n')).toEqual({ ok: true, value: undefined });
    expect(readFileSync(path, 'utf8')).toBe('a\nb\n');
  });

  it('starts a line of its own after one that a stopped run cut', async () => {
    const path = join(mkdtempSync(join(root, 'kb-')), 'list.jsonl');
    writeFileSync(path, 'a\nhal');
    await appendSafelyAt(path, 'b\n');
    expect(readFileSync(path, 'utf8')).toBe('a\nhal\nb\n');
  });

  it('is refused with the words of the disk', async () => {
    const written = await appendSafelyAt(root, 'a\n');
    expect(written.ok).toBe(false);
  });
});
