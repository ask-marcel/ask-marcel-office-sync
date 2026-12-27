import { describe, expect, it } from 'bun:test';
import { parseCalendarEvent } from './calendar-event.ts';
import type { CalendarEvent } from './calendar-event.ts';
import { emptyCalendarState, parseCalendarState, serializeCalendarState } from './calendar-state.ts';
import { parseChat } from './chat.ts';
import type { Chat } from './chat.ts';
import { chatMembers, chatPeopleOf } from './chat.ts';
import { emptyChatsState } from './chat-state.ts';
import type { ChatsState } from './chat-state.ts';
import { changedNotesOf, putAsideLine } from './mended-notes.ts';
import { addedText, chatPeople, linesText, meetingLine, meetingPeople } from './people-index.ts';

const eventOf = (over: Readonly<Record<string, unknown>>): CalendarEvent => {
  const at = { dateTime: '2026-09-10T09:00:00.0000000', timeZone: 'UTC' };
  const event = parseCalendarEvent({ id: 'a', subject: 'Offsite', type: 'singleInstance', start: at, end: at, lastModifiedDateTime: '2026-09-10T00:00:00Z', ...over });
  if (event === undefined) throw new Error('not an event');
  return event;
};

const ROOM = { type: 'resource', emailAddress: { name: 'Room Blue', address: 'room-blue@example.com' } };
const JANE = { type: 'required', emailAddress: { name: 'Jane Doe', address: 'jane@example.com' } };
const NAMELESS = { type: 'required', emailAddress: { name: 'sam@example.org', address: 'sam@example.org' } };
const WITH_PEOPLE = { type: 'exception', seriesMasterId: 's', organizer: JANE, attendees: [ROOM, JANE, NAMELESS], responseStatus: { response: 'accepted' } };

describe('the line of a meeting', () => {
  it('has its people with their addresses, an address one time, and no room', () => {
    expect(meetingLine(eventOf(WITH_PEOPLE))).toEqual({
      event_id: 'a',
      series_id: 's',
      series: false,
      start: '2026-09-10T09:00:00Z',
      cancelled: false,
      response: 'accepted',
      organizer: { name: 'Jane Doe', email: 'jane@example.com' },
      attendees: [
        { name: 'Jane Doe', email: 'jane@example.com' },
        { name: '', email: 'sam@example.org' },
      ],
    });
    expect(meetingLine(eventOf({ type: 'seriesMaster' }))).toMatchObject({ series_id: null, series: true, organizer: null, attendees: [] });
  });

  it('is added on a line of its own', () => {
    expect(addedText([{ a: 1 }, { b: 2 }])).toBe('\n{"a":1}\n{"b":2}\n');
    expect(linesText([])).toBe('');
  });

  it('of this run counts more than the one in the file', () => {
    const [old, fresh] = [meetingLine(eventOf({})), meetingLine(eventOf({ isCancelled: true }))];
    const state = { ...emptyCalendarState(), events: { a: { file: 'a.md', lastModified: '', subject: '', outputs: [] } } };

    expect(meetingPeople(linesText([old]), [fresh], state)).toBe(linesText([fresh]));
    expect(meetingPeople(linesText([old]), [], state)).toBe(linesText([old]));
  });

  it('stays in the state while the file lacks it, and a state without one says nothing of it', () => {
    const line = meetingLine(eventOf({}));

    expect(parseCalendarState(JSON.parse(serializeCalendarState({ ...emptyCalendarState(), peopleOwed: [line] })))).toMatchObject({ value: { peopleOwed: [line] } });
    const none = parseCalendarState({ ...JSON.parse(serializeCalendarState(emptyCalendarState())), peopleOwed: [] });
    expect(none.ok && Object.keys(none.value)).not.toContain('peopleOwed');
  });
});

describe('the people of a chat', () => {
  const chat = (members: unknown): Chat => {
    const parsed = parseChat({ id: '19:a@thread.v2', members }, 'u-me');
    if (parsed === undefined) throw new Error('not a chat');
    return parsed;
  };
  const RAW = [{ objectId: 'u-1', displayName: 'Li Wei', email: 'li@example.com' }, { mri: '8:orgid:u-2' }, { role: 'Admin' }, { objectId: 'u-me' }];

  it('come with what Microsoft says of each, without the owner and without one that has nothing', () => {
    const people = [
      { id: 'u-1', name: 'Li Wei', email: 'li@example.com' },
      { id: 'u-2', name: '', email: '' },
    ];

    expect(chatPeopleOf({ members: RAW }, 'u-me')).toEqual(people);
    expect(chatPeopleOf({ members: RAW.slice(0, 2) }, undefined)).toEqual(people);
    expect([chatPeopleOf({}, 'u-me'), chatPeopleOf(null, 'u-me'), chatPeopleOf({ members: 'x' }, 'u-me')]).toEqual([[], [], []]);
  });

  it('are nobody when Microsoft gives no list', () => {
    expect(chatMembers(chat(undefined))).toStrictEqual([]);
    expect(chat(RAW).members).toEqual(['Li Wei']);
    expect(chat([RAW[0]])).not.toHaveProperty('nameless');
  });

  it('are in one line with the folder and the days of the chat, by day', () => {
    const one = { ...chat(RAW), lastMessageAt: '2026-09-10T10:00:00Z' };
    const day = { file: 'x.md', messages: {} };
    const record = { name: 'x', folder: 'Chats/x', kind: one.kind, lastMessageAt: '', days: { '2026-09-10': day, '2026-09-08': day } };
    const state = { ...emptyChatsState(), chats: { [one.id]: record } } as unknown as ChatsState;
    const people = chatPeopleOf({ members: RAW }, 'u-me');

    expect(JSON.parse(chatPeople('', [{ chat: one, people }], state))).toEqual({
      chat_id: one.id,
      kind: one.kind,
      folder: 'Chats/x',
      last_message: '2026-09-10T10:00:00Z',
      days: ['2026-09-08', '2026-09-10'],
      members: people,
    });
    expect(chatPeople('', [{ chat: one, people }], emptyChatsState())).toBe('');
  });
});

describe('the notes that were put aside', () => {
  const COPIES = ['kb/_archive/2026-12-27/Chats/a.md', 'kb/_archive/2026-12-27/Chats/b.md', 'kb/_archive/2026-12-27-2/Tasks/c.md'];

  it('are told by their number and the folders of their copies', () => {
    expect(changedNotesOf('kb', COPIES)).toEqual({ count: 3, folders: ['_archive/2026-12-27', '_archive/2026-12-27-2'] });
    expect([changedNotesOf('kb', []), putAsideLine('kb', [])]).toEqual([undefined, undefined]);
    expect(putAsideLine('kb', COPIES.slice(0, 1))).toBe(
      '1 note was written again, and somebody may have written in the old one. A copy of it, as it was, is in _archive/2026-12-27/.'
    );
    expect(putAsideLine('kb', COPIES)).toBe(
      '3 notes were written again, and somebody may have written in the old ones. A copy of each, as it was, is in _archive/2026-12-27/, _archive/2026-12-27-2/.'
    );
  });
});
