import type { Chat, ChatPerson } from './chat.ts';
import type { ChatsState } from './chat-state.ts';
import { compareText } from './utilities/compare-text.ts';
import { parseJson } from './utilities/parse-json.ts';

// Who is in each chat, with the address that Teams gives, one JSON line for each. The notes show names only,
// and two people can have one name.
export const PEOPLE_INDEX = '_meta/people.jsonl';

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

type Line = readonly [string, Readonly<Record<string, unknown>>];

// The lines of an earlier file by the id under `key`. One that is no line of this file is skipped.
const linesOf = (written: string, key: string): ReadonlyArray<Line> =>
  written.split('\n').flatMap((text) => {
    const parsed = parseJson(text);
    const id = parsed.ok && isRecord(parsed.value) ? parsed.value[key] : undefined;
    return parsed.ok && isRecord(parsed.value) && typeof id === 'string' ? [[id, parsed.value]] : [];
  });

const linesText = (lines: ReadonlyArray<unknown>): string => lines.map((line) => `${JSON.stringify(line)}\n`).join('');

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
