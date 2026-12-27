import { describe, expect, it } from 'bun:test';
import { parseCalendarEvent } from '../domain/calendar-event.ts';
import type { CalendarEvent, EventChange } from '../domain/calendar-event.ts';
import { err, ok } from '../domain/result.ts';
import { createCalendarReaderFake } from '../test-helpers/calendar-reader-fake.ts';
import { createClockFake } from '../test-helpers/clock-fake.ts';
import { createFilesFake } from '../test-helpers/files-fake.ts';
import type { FilesFake } from '../test-helpers/files-fake.ts';
import { killedAfter } from '../test-helpers/killed-files.ts';
import { createLoggerFake } from '../test-helpers/logger-fake.ts';
import { createProgressFake } from '../test-helpers/progress-fake.ts';
import type { AppendText, Files } from './ports/files.ts';
import type { RecordChanges } from './ports/record-changes.ts';
import { createSyncCalendar } from './sync-calendar.ts';

const PEOPLE = 'kb/Calendar/_meta/people.jsonl';
const JANE = { emailAddress: { name: 'Jane Doe', address: 'jane@example.com' } };
const NAMELESS = { emailAddress: { name: 'sam@example.org', address: 'sam@example.org' } };
const NO_ADDRESS = { emailAddress: { name: 'Meeting room 4' } };

const event = (id: string, day: string, over: Readonly<Record<string, unknown>> = {}): CalendarEvent => {
  const at = { dateTime: `${day}T09:00:00.0000000`, timeZone: 'UTC' };
  const raw = {
    id,
    subject: `Meeting ${id}`,
    type: 'singleInstance',
    start: at,
    end: at,
    organizer: JANE,
    attendees: [NAMELESS, NO_ADDRESS],
    responseStatus: { response: 'accepted' },
  };
  const parsed = parseCalendarEvent({ ...raw, lastModifiedDateTime: `${day}T00:00:00Z`, ...over });
  if (parsed === undefined) throw new Error('not an event');
  return parsed;
};

type Asked = {
  readonly events: ReadonlyArray<CalendarEvent>;
  readonly changes?: ReadonlyArray<EventChange>;
  readonly appendText?: AppendText | 'none';
  readonly recordChanges?: RecordChanges;
};

const createWhole =
  (files: Files): AppendText =>
  async (path, text) => {
    const before = await files.readText(path);
    return files.writeText(path, `${before.ok ? before.value : ''}${text}`);
  };

// How the disk takes the lines of a run that is killed: `on` is the disk of that run, `disk` the one that stays.
const createAppending =
  (disk: FilesFake, on: Files, how: 'whole' | 'half' | 'refused'): AppendText =>
  async (path, text) => {
    if (how === 'refused') return err({ kind: 'write-failed', path, message: 'held open' });
    const done = await createWhole(on)(path, text).catch(() => undefined);
    if (done !== undefined) return done;
    if (how === 'half') await createWhole(disk)(path, text.slice(0, text.length / 2));
    throw new Error('killed');
  };

const run = async (files: Files, { events, changes, appendText = createWhole(files), recordChanges }: Asked): Promise<Awaited<ReturnType<ReturnType<typeof createSyncCalendar>>>> =>
  createSyncCalendar({
    reader: createCalendarReaderFake({
      changes: changes ?? events.map(({ id }) => ({ id, removed: false })),
      deltaLink: 'https://graph/delta?token=next',
      events: Object.fromEntries(events.map((one) => [one.id, one])),
    }),
    files,
    clock: createClockFake('2026-09-12T14:00:00Z'),
    logger: createLoggerFake(),
    progress: createProgressFake(),
    kbRoot: 'kb',
    timezone: 'UTC',
    ...(appendText === 'none' ? {} : { appendText }),
  })({ dryRun: false, concurrency: 1, ...(recordChanges === undefined ? {} : { recordChanges }) });

const linesOf = (files: FilesFake): ReadonlyArray<Record<string, unknown>> =>
  (files.written.get(PEOPLE) ?? '')
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe('who is in the meetings of the copy', () => {
  it('has one line for each meeting, by start, with the addresses that Microsoft gives and empty text for what it does not say', async () => {
    const files = createFilesFake();
    await run(files, { events: [event('a', '2026-09-11', { organizer: undefined, isCancelled: true, attendees: [] }), event('b', '2026-09-10')] });

    expect(linesOf(files)).toEqual([
      {
        event_id: 'b',
        series_id: null,
        series: false,
        start: '2026-09-10T09:00:00Z',
        cancelled: false,
        response: 'accepted',
        organizer: { name: 'Jane Doe', email: 'jane@example.com' },
        attendees: [
          { name: '', email: 'sam@example.org' },
          { name: 'Meeting room 4', email: '' },
        ],
      },
      { event_id: 'a', series_id: null, series: false, start: '2026-09-11T09:00:00Z', cancelled: true, response: 'accepted', organizer: null, attendees: [] },
    ]);
  });

  it('leaves out a room or a device, which has an address but is no person', async () => {
    const room = { type: 'resource', emailAddress: { name: 'Room Blue', address: 'room-blue@example.com' } };
    const files = createFilesFake();
    await run(files, { events: [event('a', '2026-09-10', { attendees: [room, JANE] })] });

    expect(linesOf(files).map(({ attendees }) => attendees)).toEqual([[{ name: 'Jane Doe', email: 'jane@example.com' }]]);
    expect([...files.written.values()].some((text) => text.includes('Room Blue'))).toBe(true);
  });

  it('does not make a meeting with a room look changed in a copy that an older version made', async () => {
    const ROOM = { type: 'resource', emailAddress: { name: 'Room Blue', address: 'room-blue@example.com' } };
    const withAnswer = (response: string, lastModifiedDateTime: string): CalendarEvent =>
      event('a', '2026-09-10', { attendees: [JANE, ROOM], responseStatus: { response }, lastModifiedDateTime });
    const older = withAnswer('notResponded', '2026-09-08T00:00:00Z');
    const files = createFilesFake();
    await run(files, { events: [{ ...older, attendees: older.attendees.map(({ name, address, response, required }) => ({ name, address, response, required })) }] });
    const seen: unknown[] = [];
    const recordChanges: RecordChanges = async (changes) => {
      seen.push(...changes);
      return ok(undefined);
    };
    await run(files, { events: [withAnswer('accepted', '2026-09-09T00:00:00Z')], recordChanges });

    expect(seen).toMatchObject([{ what: ['response'] }]);
  });

  it('says which line is a series, and which series a date with a note of its own is of', async () => {
    const files = createFilesFake();
    await run(files, { events: [event('s', '2026-09-01', { type: 'seriesMaster' }), event('x', '2026-09-08', { type: 'exception', seriesMasterId: 's' })] });

    expect(linesOf(files).map(({ event_id, series, series_id }) => [event_id, series, series_id])).toEqual([
      ['s', true, null],
      ['x', false, 's'],
    ]);
  });

  it('has the new people of a meeting that changed, the old ones of one that did not, and no line of one that is deleted', async () => {
    const files = createFilesFake();
    await run(files, { events: ['c', 'b', 'a'].map((id) => event(id, '2026-09-10')) });
    const changed = event('b', '2026-09-10', { attendees: [JANE], lastModifiedDateTime: '2026-09-12T00:00:00Z' });
    await run(files, {
      events: [changed],
      changes: [
        { id: 'b', removed: false },
        { id: 'c', removed: true },
      ],
    });

    expect(linesOf(files).map(({ event_id, attendees }) => [event_id, (attendees as ReadonlyArray<{ readonly email: string }>).map(({ email }) => email)])).toEqual([
      ['a', ['sam@example.org', '']],
      ['b', ['jane@example.com']],
    ]);
  });

  it('is not written again by a run that changes nothing in it', async () => {
    const files = createFilesFake();
    await run(files, { events: [event('a', '2026-09-10')] });
    const before = files.writeLog.length;
    await run(files, { events: [event('a', '2026-09-10')] });

    expect(files.writeLog.slice(before)).not.toContain(PEOPLE);
  });

  it('is the same after a run that was killed after any write and the run after it', async () => {
    const events = ['a', 'b', 'c'].map((id) => event(id, '2026-09-10'));
    const whole = createFilesFake();
    const counting = killedAfter(whole, Infinity);
    await run(counting.files, { events });

    for (let last = 1; last < counting.writes(); last += 1) {
      const files = createFilesFake();
      await run(killedAfter(files, last).files, { events }).catch(() => undefined);
      await run(files, { events });
      expect(files.written.get(PEOPLE)).toBe(whole.written.get(PEOPLE) ?? '');
    }
  });

  it('is written at the end when nothing could be added to it on the way', async () => {
    const files = createFilesFake();
    await run(files, { events: [event('a', '2026-09-10')], appendText: 'none' });

    expect(linesOf(files)).toHaveLength(1);
  });

  // `half`: killed in the middle of a line. `refused`: the disk takes no line. Then a second run is killed too, and one ends.
  it.each(['whole', 'half', 'refused'] as const)('loses no meeting when two runs in a row are killed after any write, and each append is %s', async (appends) => {
    const events = ['a', 'b', 'c'].map((id) => event(id, '2026-09-10'));
    const changed = [event('a', '2026-09-10', { attendees: [JANE], lastModifiedDateTime: '2026-09-12T00:00:00Z' }), ...events.slice(1)];
    const last = createFilesFake();
    await run(last, { events: changed });

    const wrong: string[] = [];
    for (let first = 1; first < 14; first += 1) {
      for (let second = 1; second < 14; second += 1) {
        const files = createFilesFake();
        for (const [most, asked] of [
          [first, events],
          [second, changed],
        ] as const) {
          const on = killedAfter(files, most).files;
          await run(on, { events: asked, appendText: createAppending(files, on, appends) }).catch(() => undefined);
        }
        await run(files, { events: changed });
        if (files.written.get(PEOPLE) !== last.written.get(PEOPLE)) wrong.push(`${first} and ${second}`);
      }
    }
    expect(wrong).toStrictEqual([]);
  });

  it('comes with the next run, also one with nothing new, when the disk took no line and the run was stopped', async () => {
    const files = createFilesFake();
    const refusing: Files = { ...files, writeText: async (path, text) => (path === PEOPLE ? err({ kind: 'write-failed', path, message: 'full' }) : files.writeText(path, text)) };
    await run(refusing, { events: [event('a', '2026-09-10')] });
    expect(files.written.has(PEOPLE)).toBe(false);
    await run(files, { events: [], changes: [] });

    expect(linesOf(files).map(({ event_id }) => event_id)).toEqual(['a']);
    expect(files.written.get('kb/Calendar/.sync-state.json')).not.toContain('peopleOwed');
  });

  it('is named as failed when it cannot be read or written, and an old one that cannot be read stays', async () => {
    const files = createFilesFake({ texts: { [PEOPLE]: '{"event_id":"old"}\n' } });
    const unread: Files = { ...files, readText: async (path) => (path === PEOPLE ? err({ kind: 'read-failed', path, message: 'held open' }) : files.readText(path)) };
    const done = await run(unread, { events: [event('a', '2026-09-10')], appendText: 'none' });
    const refused = await run(createFilesFake({ failWritesMatching: 'people.jsonl' }), { events: [event('a', '2026-09-10')] });

    expect(done).toEqual(ok(expect.objectContaining({ notes: expect.objectContaining({ failed: [{ path: '_meta/people.jsonl', reason: 'held open' }] }) })));
    expect(done.ok && done.value.summary.failed).toBe(1);
    expect(files.written.get(PEOPLE)).toBe('{"event_id":"old"}\n');
    expect(refused.ok && refused.value.notes.failed.map(({ path }) => path)).toEqual(['_meta/people.jsonl']);
  });
});
