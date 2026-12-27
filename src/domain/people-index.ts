import type { CalendarEvent } from './calendar-event.ts';
import type { CalendarState } from './calendar-state.ts';
import type { Chat, ChatPerson } from './chat.ts';
import type { ChatsState } from './chat-state.ts';
import { compareText } from './utilities/compare-text.ts';
import { parseJson } from './utilities/parse-json.ts';

// Who was in each meeting and each chat, with the address that Microsoft gives, one JSON line for each. The notes show names only,
// and two people can have one name.
export const PEOPLE_INDEX = '_meta/people.jsonl';

// Empty text for what Microsoft does not say.
type Person = { readonly name: string; readonly email: string };

// The names are those in the file. `series` is a recurring meeting as a whole, and `series_id` the one that a single date is of.
export type MeetingLine = {
  readonly event_id: string;
  readonly series_id: string | null;
  readonly series: boolean;
  readonly start: string;
  readonly cancelled: boolean;
  readonly response: string;
  readonly organizer: Person | null;
  readonly attendees: ReadonlyArray<Person>;
};

// A person without a name is called by the address elsewhere. Here that would say the same thing twice.
const personOf = ({ name, address }: { readonly name: string; readonly address: string }): Person => ({ name: name === address ? '' : name, email: address });

export const meetingLine = (event: CalendarEvent): MeetingLine => ({
  event_id: event.id,
  series_id: event.seriesMasterId ?? null,
  series: event.kind === 'seriesMaster',
  start: event.start,
  cancelled: event.cancelled,
  response: event.response,
  organizer: event.organizer === undefined ? null : personOf(event.organizer),
  attendees: event.attendees.filter(({ isRoom }) => isRoom !== true).map(personOf),
});

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

type Line = readonly [string, Readonly<Record<string, unknown>>];

// The lines of an earlier file by the id under `key`. The last one of an id counts: a run that was killed leaves two. The last line
// of a run that was killed while it wrote is skipped.
const linesOf = (written: string, key: string): ReadonlyArray<Line> =>
  written.split('\n').flatMap((text) => {
    const parsed = parseJson(text);
    const id = parsed.ok && isRecord(parsed.value) ? parsed.value[key] : undefined;
    return parsed.ok && isRecord(parsed.value) && typeof id === 'string' ? [[id, parsed.value]] : [];
  });

export const linesText = (lines: ReadonlyArray<unknown>): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

// The same to add to a file that a run left behind that was killed: its last line can be half a one, so the first starts on a new line.
export const addedText = (lines: ReadonlyArray<unknown>): string => `\n${linesText(lines)}`;

// The lines that a state keeps for the file, since the disk did not take them.
export const meetingLinesIn = (raw: unknown): ReadonlyArray<MeetingLine> =>
  (Array.isArray(raw) ? raw : []).filter((line): line is MeetingLine => isRecord(line) && typeof line['event_id'] === 'string');

const startOf = (line: Readonly<Record<string, unknown>>): string => (typeof line['start'] === 'string' ? line['start'] : '');

// One line for each event of the copy whose people are known, by start. An event that an older version wrote has none until it is read again.
export const meetingPeople = (written: string, fresh: ReadonlyArray<MeetingLine>, state: CalendarState): string => {
  const lines = new Map<string, Readonly<Record<string, unknown>>>([...linesOf(written, 'event_id'), ...fresh.map((line) => [line.event_id, line] as const)]);
  const held = [...lines].filter(([id]) => state.events[id] !== undefined);
  return linesText(held.toSorted(([one, left], [other, right]) => compareText(startOf(left), startOf(right)) || compareText(one, other)).map(([, line]) => line));
};

export type ListedPeople = { readonly chat: Chat; readonly people: ReadonlyArray<ChatPerson> };

// One line for each chat of the copy whose people are known, by id. A chat that is not in the list now keeps the people of its last line.
export const chatPeople = (written: string, listed: ReadonlyArray<ListedPeople>, state: ChatsState): string => {
  const now = listed.map(({ chat, people }) => [chat.id, { chat_id: chat.id, kind: chat.kind, last_message: chat.lastMessageAt, members: people }] as const);
  const lines = new Map<string, Readonly<Record<string, unknown>>>([...linesOf(written, 'chat_id'), ...now]);
  return linesText(
    [...lines]
      .toSorted(([one], [other]) => compareText(one, other))
      .flatMap(([id, line]) => {
        const record = state.chats[id];
        if (record === undefined) return [];
        const { chat_id, kind, last_message, members } = line;
        return [{ chat_id, kind, folder: record.folder, last_message, days: Object.keys(record.days).toSorted(compareText), members }];
      })
  );
};
