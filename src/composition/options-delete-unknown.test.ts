import { describe, expect, it } from 'bun:test';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import { USAGE, parseOptions } from './options.ts';
import { preparePrune } from './prune-plan.ts';

const parse = (line: string): ReturnType<typeof parseOptions> => parseOptions(line.split(' '));

describe('--delete-unknown', () => {
  it('is for one prune, also a dry run', () => {
    expect(parse('prune --older-than 30 --delete-unknown --dry-run')).toMatchObject({ ok: true, value: { deleteUnknown: true, dryRun: true } });
    expect(USAGE).toContain('--delete-unknown');
  });

  it('does not work with a sync, an update or a get', () => {
    for (const line of ['--delete-unknown', 'update --prune-older-than 30 --delete-unknown'])
      expect(parse(line)).toEqual({ ok: false, error: { kind: 'bad-option', message: '--delete-unknown works only with prune' } });
    expect(parse('get a1 --delete-unknown').ok).toBe(false);
  });

  it('is asked of the prune, and is never in what the settings keep', async () => {
    const files = createFilesFake({ texts: { 'kb/.sync-settings.json': '{"pruneDays": 30}' } });
    const prepared = async (line: string): Promise<unknown> => {
      const options = parse(line);
      return options.ok ? preparePrune(options.value, 'kb', files, '2026-12-28') : undefined;
    };

    expect(await prepared('prune --delete-unknown')).toEqual({
      ok: true,
      value: { request: { days: 30, skip: [], keepFolders: [], keepList: new Set(), dryRun: false, deleteUnknown: true } },
    });
    expect(await prepared('prune')).toEqual({ ok: true, value: { request: { days: 30, skip: [], keepFolders: [], keepList: new Set(), dryRun: false } } });
  });
});
