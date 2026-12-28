import { afterAll, describe, expect, it } from 'bun:test';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createDisk } from './disk.ts';
import { appendSafelyAt } from './files-bun.ts';

const root = mkdtempSync(join(tmpdir(), 'contoso-safe-line-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const looking = async (): Promise<void> => undefined;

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
