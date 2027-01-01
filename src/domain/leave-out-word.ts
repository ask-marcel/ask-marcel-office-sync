import { THREAD_ID_LENGTH } from './thread-id.ts';

// What `ask-marcel-office-sync leave-out` is given, told apart by its form: the address of a sender, the thread id of a conversation,
// or the id of one of its mails (the Graph id, or the Message-ID in its angle brackets).
export type LeaveOutWord =
  { readonly kind: 'address'; readonly address: string } | { readonly kind: 'thread'; readonly threadId: string } | { readonly kind: 'mail'; readonly id: string };

const ADDRESS = /^[^\s@<>]+@[^\s@<>]+$/;
const HEX = /^[\da-f]+$/;
const ID = /^(?:<[^\s<>]+>|[\w+/=-]+)$/;

// None for a word that has none of these forms, a name for example.
export const parseLeaveOutWord = (value: string): LeaveOutWord | undefined => {
  const text = value.trim();
  const small = text.toLowerCase();
  if (ADDRESS.test(text)) return { kind: 'address', address: small };
  if (small.length === THREAD_ID_LENGTH && HEX.test(small)) return { kind: 'thread', threadId: small };
  return ID.test(text) ? { kind: 'mail', id: text } : undefined;
};
