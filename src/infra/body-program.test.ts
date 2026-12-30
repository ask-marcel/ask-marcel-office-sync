import { afterAll, expect, it } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { commands } from '@ask-marcel/office-read';
import { createBodyConversion, startBodyChild } from './convert-body.ts';
import type { MarcelCommand } from './drive-reader-marcel.ts';

const PARAMS = { messageId: 'm1', keepQuoted: 'true', markQuoted: 'true' };
const NAME = 'convert-mail-to-markdown';

const mailOf = (content: string): unknown => ({
  get: async () => ({
    ok: true,
    value: {
      id: 'm1',
      subject: 'Garden',
      from: { emailAddress: { name: 'Jane Doe', address: 'jane@example.org' } },
      toRecipients: [],
      receivedDateTime: '2026-12-01T09:00:00Z',
      body: { contentType: 'html', content },
    },
  }),
});

// The real program, started by a file of its own as a package does it, with a command that never ends for a mail that says "Deep".
const CHILD = JSON.stringify(pathToFileURL(join(import.meta.dir, 'body-child.ts')).href);
const LIBRARY = JSON.stringify(import.meta.resolve('@ask-marcel/office-read'));
const NEVER_ENDS = `import { runBodyChild } from ${CHILD};
import { commands } from ${LIBRARY};
const real = commands['${NAME}'];
const execute = async (graph, params) => {
  const read = await graph.get('/me/messages/' + params.messageId);
  if (JSON.stringify(read).includes('Deep')) for (;;);
  return real.execute(graph, params);
};
await runBodyChild({ '${NAME}': { execute } });`;

const place = globalThis as { askMarcelSyncBodyChild?: ReadonlyArray<string> };

// Starts the program with these words, as a package says it, and leaves nothing for the next test.
const startedAs = async (words: ReadonlyArray<string>, work: () => Promise<void>): Promise<void> => {
  place.askMarcelSyncBodyChild = words;
  try {
    await work();
  } finally {
    delete place.askMarcelSyncBodyChild;
  }
};

const folder = mkdtempSync(join(tmpdir(), 'ask-marcel-office-sync-body-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

const fileOf = (name: string, text: string): string => {
  const path = join(folder, name);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  return path;
};

// Tables in tables: a library takes hours for them, or gives their plain text.
const slowMail = `${'<table><tr><td>'.repeat(40)}Deep words${'</td></tr></table>'.repeat(40)}`;

it('the real program gives the same text as the library, for one message after the other', async () => {
  const library = commands[NAME] as unknown as MarcelCommand;
  const command = createBodyConversion({ start: startBodyChild, timeoutMs: 30_000, places: 1 }).stoppable(NAME, library);
  const mail = mailOf('<p>Hello <b>you</b></p><table><tr><td>a</td><td>b</td></tr></table>');

  expect(await command.execute(mail, PARAMS)).toStrictEqual(JSON.parse(JSON.stringify(await library.execute(mail, PARAMS))) as never);
  expect(await command.execute(mailOf('<p>Next</p>'), PARAMS)).toMatchObject({ ok: true, value: { text: expect.stringMatching(/Next$/) } });
}, 60_000);

it('a message that never ends is stopped, and the next one gets a new program', async () => {
  const program = fileOf('never-ends.ts', NEVER_ENDS);
  await startedAs([process.execPath, program], async () => {
    const command = createBodyConversion({ start: startBodyChild, timeoutMs: 3000, places: 1 }).stoppable(NAME, commands[NAME] as unknown as MarcelCommand);

    expect(await command.execute(mailOf(slowMail), PARAMS)).toMatchObject({ ok: true, value: { simplified: true, text: expect.stringMatching(/Deep words$/) } });
    expect(await command.execute(mailOf('<p>Hello <b>you</b></p>'), PARAMS)).toMatchObject({ ok: true, value: { text: expect.stringContaining('Hello **you**') } });
  });
}, 60_000);

it('on a computer that does not start the program, a mail that would hold the run gets its plain text, and any other is converted', async () => {
  const start = (): never => {
    throw new Error('not allowed');
  };
  const told: unknown[] = [];
  const command = createBodyConversion({ start, timeoutMs: 3000, places: 1, told: (facts) => told.push(facts) }).stoppable(NAME, commands[NAME] as unknown as MarcelCommand);

  expect(await command.execute(mailOf('<table><tr><td>a <b>plain</b> table</td></tr></table>'), PARAMS)).toMatchObject({
    ok: true,
    value: { text: expect.stringContaining('a **plain** table') },
  });
  expect(await command.execute(mailOf(slowMail), PARAMS)).toMatchObject({
    ok: true,
    value: { simplified: true, reason: 'it is too large to convert, because this computer did not start the program for it', text: expect.stringMatching(/Deep words$/) },
  });
  expect(told).toStrictEqual([{ characters: slowMail.length, tableDepth: 40, cause: 'no-program' }]);
});

it('a package starts the program in its own way, also from a folder with spaces in its name', async () => {
  const text = `import { runBodyChild } from ${CHILD};\nif (process.argv.includes('--sync-body-child')) await runBodyChild();`;
  const start = fileOf('Program Files (x86)/Ask Marcel/start it.ts', text);
  let missing = 0;
  const isMissing = (): void => {
    missing += 1;
  };
  await startedAs([process.execPath, start, '--sync-body-child'], async () => {
    const options = { start: startBodyChild, timeoutMs: 30_000, places: 1, missing: isMissing };
    const command = createBodyConversion(options).stoppable(NAME, commands[NAME] as unknown as MarcelCommand);

    expect(await command.execute(mailOf('<p>Hello <b>you</b></p>'), PARAMS)).toMatchObject({ ok: true, value: { text: expect.stringContaining('Hello **you**') } });
  });
  expect(missing).toBe(0);
}, 60_000);

it('a run that is killed while its program converts takes the program with it', async () => {
  const run = fileOf(
    'run.ts',
    `const child = Bun.spawn([process.execPath, ${JSON.stringify(fileOf('never-ends-too.ts', NEVER_ENDS))}], { stdin: 'pipe', stdout: 'pipe' });
     const lines = child.stdout.getReader(); await lines.read();
     const say = (line) => { child.stdin.write(JSON.stringify(line) + '\\n'); child.stdin.flush(); };
     say({ command: '${NAME}', params: ${JSON.stringify(PARAMS)}, methods: ['get'] }); await lines.read();
     say({ ok: true, value: { id: 'm1', subject: 's', body: { contentType: 'html', content: 'Deep' } } });
     console.log(child.pid); await Bun.sleep(60_000);`
  );
  const parent = Bun.spawn([process.execPath, run], { env: process.env, stdout: 'pipe' });
  const { value } = await parent.stdout.getReader().read();
  const pid = Number(new TextDecoder().decode(value));
  const isThere = (): boolean => {
    try {
      process.kill(pid, 0);
      return true;
    } catch {
      return false;
    }
  };
  await Bun.sleep(500);

  expect(isThere()).toBe(true);
  parent.kill('SIGKILL');
  for (let tries = 0; tries < 200 && isThere(); tries += 1) await Bun.sleep(100);

  expect(isThere()).toBe(false);
}, 60_000);
