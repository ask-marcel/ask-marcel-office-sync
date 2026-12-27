import { describe, expect, it } from 'bun:test';
import { ok } from '../domain/result.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { redrawPeople } from './people-index.ts';

const PATH = 'kb/Chats/_meta/people.jsonl';

const redraw = async (files: FilesFake, next: string): Promise<{ readonly done: Awaited<ReturnType<typeof redrawPeople>>; readonly given: ReadonlyArray<string> }> => {
  const given: string[] = [];
  const done = await redrawPeople(files, PATH, (written) => {
    given.push(written);
    return next;
  });
  return { done, given };
};

describe('the file with the people, drawn again', () => {
  it('starts from nothing when there is none, and from the one before when there is one', async () => {
    const files = createFilesFake();

    expect(await redraw(files, 'one\n')).toEqual({ done: ok(undefined), given: [''] });
    expect(await redraw(files, 'two\n')).toEqual({ done: ok(undefined), given: ['one\n'] });
    expect(files.written.get(PATH)).toBe('two\n');
  });

  it('is not written when it says the same', async () => {
    const files = createFilesFake({ texts: { [PATH]: 'one\n' } });
    await redraw(files, 'one\n');

    expect(files.writeLog).toStrictEqual([]);
  });

  it('stays as it is when the disk does not give it', async () => {
    const refused = { kind: 'read-failed', path: PATH, message: 'EBUSY' } as const;
    const files = createFilesFake({ texts: { [PATH]: 'one\n' }, failReadWith: refused });

    expect(await redraw(files, 'two\n')).toEqual({ done: { ok: false, error: refused }, given: [] });
    expect(files.writeLog).toStrictEqual([]);
  });
});
