import { expect, it } from 'bun:test';
import { USAGE, asksAPerson, lockCommand, parseOptions } from './options.ts';

const messageOf = (...argv: ReadonlyArray<string>): string | undefined => {
  const parsed = parseOptions(argv);
  return parsed.ok ? undefined : parsed.error.message;
};

const TAKES = 'the address of a sender, the thread_id of a conversation, or the id of one of its mails';

it('leave-out takes one sender or conversation, or nothing, and --undo in each place', () => {
  expect(parseOptions(['leave-out'])).toMatchObject({ ok: true, value: { command: 'leave-out' } });
  for (const argv of [
    ['leave-out', '--undo', 'Wiki@contoso.com', '--out', 'copy'],
    ['--undo', 'leave-out', '--out', 'copy', 'Wiki@contoso.com'],
  ])
    expect(parseOptions(argv)).toMatchObject({ ok: true, value: { command: 'leave-out', undo: true, out: 'copy', leaveOut: { kind: 'address', address: 'wiki@contoso.com' } } });
});

it('refuses words that name no sender and no conversation, and a second one', () => {
  expect(messageOf('leave-out', 'the wiki')).toBe(`leave-out expects ${TAKES}, got: the wiki`);
  expect(messageOf('leave-out', 'a@contoso.com', 'b@contoso.com')).toBe('unexpected argument: b@contoso.com');
  expect(messageOf('leave-out', '--undo')).toBe(`leave-out --undo expects ${TAKES}`);
  expect(messageOf('leave-out', '--undo', '--help')).toBeUndefined();
  expect(messageOf('leave-out', '-h')).toBeUndefined();
});

it('refuses the options of a sync, and --undo with another command', () => {
  for (const flag of ['--mailbox', '--dry-run', '--yes']) expect(messageOf('leave-out', 'a@contoso.com', flag)).toBe(`${flag} does not work with leave-out`);
  for (const command of ['sync', 'update', 'prune']) expect(messageOf(command, '--undo')).toBe('--undo works only with leave-out');
  expect(messageOf('update', 'leave-out')).toBe('give only one command, not update and leave-out');
});

it('asks no person, waits for no other run, and is in the usage', () => {
  const parsed = parseOptions(['leave-out', 'a@contoso.com']);

  expect(parsed.ok && [asksAPerson(parsed.value), lockCommand(parsed.value)]).toEqual([false, undefined]);
  expect(USAGE).toContain('ask-marcel-office-sync leave-out [--undo]');
});
