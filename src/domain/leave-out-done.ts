import type { LeftOutEntry } from './left-out-mail.ts';

// How many mails of an entry the copy has, with their text and without.
export type HeldMails = { readonly withText: number; readonly listed: number };

// What the person wrote to a sender: one they write to can be a colleague.
export type WrittenTo = { readonly count: number; readonly last: string };

export type LeaveOutDone =
  | { readonly kind: 'list'; readonly entries: ReadonlyArray<{ readonly entry: LeftOutEntry; readonly held: HeldMails }> }
  | { readonly kind: 'left-out'; readonly entry: LeftOutEntry; readonly isNew: boolean; readonly held: HeldMails; readonly writtenTo: WrittenTo }
  // `owed`: how many mails get their text now that they did not have.
  | { readonly kind: 'undone'; readonly entry: LeftOutEntry; readonly owed: number }
  | { readonly kind: 'not-left-out' };
