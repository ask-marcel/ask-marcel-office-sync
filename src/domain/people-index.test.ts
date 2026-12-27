import { describe, expect, it } from 'bun:test';
import { emptyCalendarState } from './calendar-state.ts';
import type { CalendarState, EventRecord } from './calendar-state.ts';
import { emptyChatsState } from './chat-state.ts';
import type { ChatsState } from './chat-state.ts';
import { chatPeople, meetingLinesIn, meetingPeople } from './people-index.ts';
import type { MeetingLine } from './people-index.ts';

const textOf = (lines: ReadonlyArray<unknown>): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

const meeting = (event_id: string, start: string): MeetingLine => ({
  event_id,
  series_id: null,
  series: false,
  start,
  cancelled: false,
  response: '',
  organizer: null,
  attendees: [],
});

const calendarOf = (ids: ReadonlyArray<string>): CalendarState => {
  const record: EventRecord = { file: 'kb/Calendar/2026-09-10/Offsite.md', lastModified: '', subject: 'Offsite', outputs: [] };
  return { ...emptyCalendarState(), events: Object.fromEntries(ids.map((id) => [id, record])) };
};

// The id of a chat is a text, so a line with the number 5 is not the one of chat "5".
const chatsOf = (ids: ReadonlyArray<string>): ChatsState => ({
  ...emptyChatsState(),
  chats: Object.fromEntries(ids.map((id) => [id, { name: id, folder: `Chat ${id}`, kind: 'group', lastMessageAt: '', days: {} }])),
});

const NO_LINES = ['null', '5', '"5"', '[5]', '{"chat_id":5,"event_id":5}', '{"chat_id":"5","event_id":"5"', ''].join('\n');

describe('the file with the people', () => {
  it('leaves out each line that is not one of it, and keeps the others', () => {
    const line = { chat_id: '5', kind: 'group', folder: 'Chat 5', last_message: 'x', days: [], members: [] };

    expect(chatPeople(`${NO_LINES}\n`, [], chatsOf(['5']))).toBe('');
    expect(chatPeople(`${NO_LINES}\n${textOf([line])}`, [], chatsOf(['5']))).toBe(textOf([line]));
    expect(meetingPeople(`${NO_LINES}\n${textOf([meeting('5', '2026-09-10')])}`, [], calendarOf(['5']))).toBe(textOf([meeting('5', '2026-09-10')]));
  });

  it('has the chats by id, and the meetings by start, two of the same start by id', () => {
    const line = (chat_id: string): unknown => ({ chat_id, kind: 'group', folder: `Chat ${chat_id}`, last_message: '', days: [], members: [] });
    const [late, second, first] = [meeting('a', '2026-09-12'), meeting('c', '2026-09-10'), meeting('b', '2026-09-10')];

    expect(chatPeople(textOf([line('b'), line('a')]), [], chatsOf(['a', 'b']))).toBe(textOf([line('a'), line('b')]));
    expect(meetingPeople(textOf([late, second]), [first], calendarOf(['a', 'b', 'c']))).toBe(textOf([first, second, late]));
  });

  it('puts a meeting whose line has no start first, and has no line of one that is not in the copy', () => {
    const [known, odd] = [meeting('a', '2026-09-10'), { event_id: 'z', start: 7 }];

    expect(meetingPeople(textOf([known, odd, meeting('gone', '2026-09-01')]), [], calendarOf(['a', 'z']))).toBe(textOf([odd, known]));
  });
});

describe('the lines that a state keeps for the file', () => {
  it('are those with the id of an event, and none when the state has no list', () => {
    const line = meeting('a', '2026-09-10');

    expect(meetingLinesIn([line, null, 5, { event_id: 5 }])).toEqual([line]);
    expect([meetingLinesIn(undefined), meetingLinesIn({ 0: line })]).toEqual([[], []]);
  });
});
