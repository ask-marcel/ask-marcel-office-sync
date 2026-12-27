import { describe, expect, it } from 'bun:test';
import { parseCalendarEvent } from '../domain/calendar-event.ts';
import type { CalendarEvent } from '../domain/calendar-event.ts';
import { err, ok } from '../domain/result.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake, FilesFakeSeed } from '../test-helpers/files-fake.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import type { LoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { AppendText } from './ports/files.ts';
import { createSyncCalendar } from './sync-calendar.ts';

const event = (id: string): CalendarEvent => {
  const at = { dateTime: '2026-09-10T09:00:00.0000000', timeZone: 'UTC' };
  const parsed = parseCalendarEvent({ id, subject: `Meeting ${id}`, type: 'singleInstance', start: at, end: at, lastModifiedDateTime: '2026-09-10T00:00:00Z' });
  if (parsed === undefined) throw new Error('not an event');
  return parsed;
};

const EVENTS = ['a', 'b', 'c'].map(event);

type Ran = { readonly files: FilesFake; readonly logger: LoggerFake; readonly added: ReadonlyArray<string> };

const run = async (append: AppendText, seed: FilesFakeSeed = {}): Promise<Ran> => {
  const [files, logger, added] = [createFilesFake(seed), createLoggerFake(), [] as string[]];
  await createSyncCalendar({
    reader: createCalendarReaderFake({
      changes: EVENTS.map(({ id }) => ({ id, removed: false })),
      deltaLink: 'next',
      events: Object.fromEntries(EVENTS.map((one) => [one.id, one])),
    }),
    files,
    clock: createClockFake('2026-09-12T14:00:00Z'),
    logger,
    progress: createProgressFake(),
    kbRoot: 'kb',
    timezone: 'UTC',
    appendText: async (path, text) => {
      added.push(text);
      return append(path, text);
    },
  })({ dryRun: false, concurrency: 1 });
  return { files, logger, added };
};

const idsIn = (text: string): ReadonlyArray<string> => [...text.matchAll(/"event_id":"([^"]+)"/g)].map(([, id = '']) => id);

const failures = ({ logger }: Ran): unknown => logger.calls.filter(({ event: name }) => name !== 'calendar.synced' && name.includes('people'));

describe('the lines of the people that a sync of the calendar adds on its way', () => {
  it('has each meeting one time when the disk takes them', async () => {
    const ran = await run(async () => ok(undefined));

    expect(ran.added.map(idsIn)).toEqual([['a'], ['b'], ['c']]);
    expect(failures(ran)).toStrictEqual([]);
  });

  it('tries the lines again that the disk did not take, and says why it did not', async () => {
    const ran = await run(async (path) => err({ kind: 'write-failed', path, message: 'held open' }));

    expect(ran.added.map(idsIn)).toEqual([['a'], ['a', 'b'], ['a', 'b', 'c']]);
    expect(failures(ran)).toEqual(Array.from({ length: 3 }, () => ({ level: 'warn', event: 'people.failed', meta: { cause: 'write-failed' } })));
  });

  it('says why the file could not be drawn at the end', async () => {
    const ran = await run(async () => ok(undefined), { failWritesMatching: 'people.jsonl' });

    expect(failures(ran)).toEqual([{ level: 'warn', event: 'people.failed', meta: { cause: 'write-failed' } }]);
  });
});
