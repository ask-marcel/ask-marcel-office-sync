import { describe, expect, it } from 'bun:test';
import { parseCalendarEvent } from './calendar-event.ts';
import { eventMarks } from './calendar-state.ts';

const contentOf = (attendees: ReadonlyArray<unknown>): unknown => {
  const at = { dateTime: '2026-09-10T09:00:00.0000000', timeZone: 'UTC' };
  const event = parseCalendarEvent({ id: 'a', subject: 'Offsite', type: 'singleInstance', start: at, end: at, lastModifiedDateTime: '2026-09-10T00:00:00Z', attendees });
  if (event === undefined) throw new Error('not an event');
  return eventMarks(event)['content'];
};

const jane = (over: Readonly<Record<string, unknown>> = {}): unknown => ({
  type: 'required',
  status: { response: 'accepted' },
  emailAddress: { name: 'Jane Doe', address: 'jane@example.com' },
  ...over,
});

describe('the mark of what the note of a meeting shows', () => {
  it.each([
    ['an answer', jane({ status: { response: 'declined' } })],
    ['a name', jane({ emailAddress: { name: 'Jane Roe', address: 'jane@example.com' } })],
    ['an address', jane({ emailAddress: { name: 'Jane Doe', address: 'jane.doe@example.com' } })],
    ['whether somebody must come', jane({ type: 'optional' })],
  ])('is another one when %s of a guest changes', (_what, changed) => {
    expect(contentOf([changed])).not.toBe(contentOf([jane()]));
    expect(contentOf([jane()])).toBe(contentOf([jane()]));
  });
});
