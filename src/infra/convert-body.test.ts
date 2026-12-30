import { describe, expect, it } from 'bun:test';
import type { BodyChild } from './convert-body.ts';
import { bodyProgram, createBodyConversion } from './convert-body.ts';
import type { MarcelCommand } from './drive-reader-marcel.ts';

const LIMIT_MS = 40;
// A comment is no text of the message, and makes it a large one.
const padded = (html: string): string => `${html}<!--${'x'.repeat(100_000)}-->`;
const DEEP = padded('<table><tr><td><table><tr><td>Deep words</td></tr></table></td></tr></table>');

type World = { readonly said: string[]; readonly told: unknown[]; started: number; killed: number };

const createWorld = (): World => ({ said: [], told: [], started: 0, killed: 0 });

// A program that asks for the message named in its parameters, and then answers with its text in capitals. A message that holds
// `Deep` never ends, and one that holds `crash` ends the program.
const startProgram = (world: World): BodyChild => {
  world.started += 1;
  const lines: Array<string | undefined> = ['{"ready":true}'];
  const waiting: Array<(line: string | undefined) => void> = [];
  const write = (line: string | undefined): void => {
    const next = waiting.shift();
    if (next === undefined) lines.push(line);
    else next(line);
  };
  const answer = (given: { readonly ok: boolean; readonly value?: { readonly body: { readonly content: string } } }): void => {
    const html = given.value?.body.content ?? '';
    if (html.includes('Deep')) return;
    if (html.includes('crash')) return write(undefined);
    write('a line that the library printed');
    write(JSON.stringify({ done: given.ok ? { ok: true, value: { text: html.toUpperCase() } } : given }));
  };
  return {
    next: async () => (lines.length > 0 ? lines.shift() : new Promise((resolve) => waiting.push(resolve))),
    say: (line) => {
      world.said.push(line);
      const said = JSON.parse(line) as { readonly params?: { readonly id: string }; readonly ok: boolean };
      if (said.params === undefined) answer(said);
      else write(JSON.stringify({ ask: 'get', args: [`/messages/${said.params.id}`] }));
    },
    kill: () => {
      world.killed += 1;
    },
  };
};

const inThisProcess: MarcelCommand = { execute: async () => ({ ok: true, value: { text: 'converted here' } }) };

const graph = (bodies: Readonly<Record<string, string>>): unknown => ({
  name: 'no method',
  get: async (path: string) => {
    const content = bodies[path.replace('/messages/', '')];
    return content === undefined ? { ok: false, error: { type: 'api_error', status: 404, message: 'no such message' } } : { ok: true, value: { body: { content } } };
  },
});

const conversion = (world: World, places = 1, start = (): BodyChild => startProgram(world)): MarcelCommand =>
  createBodyConversion({ start, timeoutMs: LIMIT_MS, places, told: (facts) => world.told.push(facts) }).stoppable('convert-mail-to-markdown', inThisProcess);

const simple = (text: string, reason: string): unknown => {
  const top = `> This message is not converted in full: ${reason}. Here is its plain text, without its tables, links and pictures.`;
  return {
    ok: true,
    value: {
      contentType: 'text/markdown',
      text: `${top}

${text}`,
      simplified: true,
      reason,
    },
  };
};

describe('converting the body of a message in a program that can be stopped', () => {
  it('a message that converts in time gives what the command answered, and one program converts them all', async () => {
    const world = createWorld();
    const command = conversion(world);
    const source = graph({ a: '<p>One</p>', b: '<p>Two</p>' });

    expect(await command.execute(source, { id: 'a' })).toStrictEqual({ ok: true, value: { text: '<P>ONE</P>' } });
    expect(await command.execute(source, { id: 'b' })).toStrictEqual({ ok: true, value: { text: '<P>TWO</P>' } });
    expect(world).toMatchObject({ started: 1, killed: 0, told: [] });
    expect(JSON.parse(world.said[0] ?? '')).toStrictEqual({ command: 'convert-mail-to-markdown', params: { id: 'a' }, methods: ['get'] });
  });

  it('a message that takes too long gives its plain text, its program is stopped, and the next message gets a new one', async () => {
    const world = createWorld();
    const command = conversion(world);
    const source = graph({ deep: DEEP, a: '<p>One</p>' });

    expect(await command.execute(source, { id: 'deep' })).toStrictEqual(simple('Deep words', 'the conversion took longer than 0.04 s') as never);
    expect(await command.execute(source, { id: 'a' })).toStrictEqual({ ok: true, value: { text: '<P>ONE</P>' } });
    expect(world).toMatchObject({ started: 2, killed: 1, told: [{ characters: DEEP.length, tableDepth: 2, cause: 'too-long' }] });
  });

  it('a message like one that took too long is not tried, and its program stays', async () => {
    const world = createWorld();
    const command = conversion(world);
    // Half as large with tables as deep, one letter less than half, and as large with no table in a table.
    const nested = '<table><tr><td><table></table></td></tr></table>';
    const slow = `${nested}Deep${'x'.repeat(200_000 - nested.length - 4)}`;
    const source = graph({ slow, half: `${nested}${'y'.repeat(100_000 - nested.length)}`, less: `${nested}${'y'.repeat(99_999 - nested.length)}`, flat: 'y'.repeat(200_000) });
    await command.execute(source, { id: 'slow' });

    const half = await command.execute(source, { id: 'half' });

    expect(half).toStrictEqual(simple('y'.repeat(100_000 - nested.length), 'the conversion of a message like it took longer than 0.04 s') as never);
    expect(await command.execute(source, { id: 'less' })).toMatchObject({ value: { text: expect.stringMatching(/Y$/) } });
    expect(await command.execute(source, { id: 'flat' })).toMatchObject({ value: { text: 'Y'.repeat(200_000) } });
    expect(world.told).toMatchObject([{ cause: 'too-long' }, { cause: 'like-one-before', characters: 100_000, tableDepth: 2 }]);
    expect(world).toMatchObject({ started: 2, killed: 1 });
  });

  it('a slow message holds one place, and the messages beside it go on', async () => {
    const world = createWorld();
    const command = conversion(world, 2);
    const source = graph({ deep: DEEP, a: 'one', b: 'two' });
    const ended: string[] = [];
    const run = async (id: string): Promise<void> => {
      await command.execute(source, { id });
      ended.push(id);
    };

    await Promise.all([run('deep'), run('a'), run('b')]);

    expect(ended).toStrictEqual(['a', 'b', 'deep']);
    expect(world.started).toBe(2);
  });

  it('a message whose program ends gets a second one, and then gives its plain text too', async () => {
    const world = createWorld();

    expect(await conversion(world).execute(graph({ a: '<p>crash</p>' }), { id: 'a' })).toStrictEqual(simple('crash', 'the conversion ended with no result') as never);
    expect(world).toMatchObject({ started: 2, killed: 2, told: [{ cause: 'ended' }] });
  });

  const noText: BodyChild = { next: async () => undefined, say: () => undefined, kill: () => undefined };

  // Ready, and gone before it asks for the message.
  const endsUnread = (): BodyChild => {
    const lines = ['{"ready":true}'];
    return { ...noText, next: async () => lines.shift() };
  };

  it('a program that ends before it reads the message leaves no empty text: a new one is started one time', async () => {
    const world = createWorld();
    const starts = [endsUnread, (): BodyChild => startProgram(world)];
    const command = conversion(world, 1, () => (starts.shift() ?? endsUnread)());

    expect(await command.execute(graph({ a: '<p>One</p>' }), { id: 'a' })).toStrictEqual({ ok: true, value: { text: '<P>ONE</P>' } });
    expect(await command.execute(graph({ b: DEEP.replace('Deep', 'More') }), { id: 'b' })).toMatchObject({ value: { text: expect.stringContaining('MORE WORDS') } });
    expect(world.told).toStrictEqual([]);
  });

  it('a small message that stopped its program says nothing of the messages like it', async () => {
    const world = createWorld();
    const command = conversion(world);
    const source = graph({ a: 'crash', b: 'more than crush' });
    await command.execute(source, { id: 'a' });

    expect(await command.execute(source, { id: 'b' })).toStrictEqual({ ok: true, value: { text: 'MORE THAN CRUSH' } });
  });

  it('a large message whose program ends is not tried a second time', async () => {
    const world = createWorld();

    expect(await conversion(world).execute(graph({ a: padded('crash') }), { id: 'a' })).toStrictEqual(simple('crash', 'the conversion ended with no result') as never);
    expect(world).toMatchObject({ started: 1, killed: 1 });
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a word', 'done'],
    ['a success with no value', { ok: true }],
    ['a success with no text', { ok: true, value: { text: 5 } }],
    ['an error with no reason', { ok: false }],
    ['something else', { ok: 'yes', error: {}, value: { text: 'a' } }],
  ])('a program that answers %s did not convert the message, which keeps its plain text', async (_name, done) => {
    const start = (): BodyChild => {
      const lines = ['{"ready":true}', '{"ask":"get","args":["/messages/a"]}', `{"done":${JSON.stringify(done) ?? 'null'}}`];
      return { ...noText, next: async () => lines.shift() };
    };

    expect(await conversion(createWorld(), 1, start).execute(graph({ a: '<p>Hello</p>' }), { id: 'a' })).toStrictEqual(
      simple('Hello', 'the conversion ended with no result') as never
    );
  });

  it('an installation with no program says so one time', async () => {
    let missing = 0;
    const reading = {
      start: (): BodyChild => noText,
      timeoutMs: LIMIT_MS,
      places: 2,
      missing: (): void => {
        missing += 1;
      },
    };
    const command = createBodyConversion(reading).stoppable('convert-mail-to-markdown', inThisProcess);
    await Promise.all(['a', 'b', 'c'].map(async (id) => command.execute(graph({}), { id })));

    expect(missing).toBe(1);
  });

  it('a package in one file says how it starts the program, each word as one argument', () => {
    const words = ['C:/Program Files/Ask Marcel/ask-marcel.exe', '--sync-body-child'];

    expect(bodyProgram({ askMarcelSyncBodyChild: words })).toStrictEqual(words);
    expect(bodyProgram()).toStrictEqual([process.execPath, `${import.meta.dir}/body-child.ts`]);
  });

  it('when the new one ends before it reads too, the library converts in this process from then on', async () => {
    let started = 0;
    const world = createWorld();
    const command = conversion(world, 1, () => {
      started += 1;
      return endsUnread();
    });

    expect(await command.execute(graph({}), { id: 'a' })).toStrictEqual({ ok: true, value: { text: 'converted here' } });
    expect(await command.execute(graph({}), { id: 'b' })).toStrictEqual({ ok: true, value: { text: 'converted here' } });
    expect(started).toBe(2);
    expect(world.told).toStrictEqual([]);
  });

  it('a refusal of Microsoft goes through the command and comes back as it is', async () => {
    expect(await conversion(createWorld()).execute(graph({}), { id: 'gone' })).toStrictEqual({ ok: false, error: { type: 'api_error', status: 404, message: 'no such message' } });
  });

  it('a call that throws is a refusal, and so is a method that the graph does not have', async () => {
    const throwing = {
      get: async () => {
        throw new Error('no line');
      },
    };

    expect(await conversion(createWorld()).execute(throwing, { id: 'a' })).toStrictEqual({ ok: false, error: { type: 'api_error', message: 'no line' } });
    expect(await conversion(createWorld()).execute({}, { id: 'a' })).toStrictEqual({ ok: false, error: { type: 'api_error', message: 'the library asked for get' } });
  });

  it('a post is read with the replies under it', async () => {
    const world = createWorld();
    const withReplies = { get: async () => ({ ok: true, value: { body: { content: 'crash' }, value: [{ body: { content: '<p>Reply</p>' } }, { body: 3 }, 'no'] } }) };

    expect(await conversion(world).execute(withReplies, { id: 'a' })).toStrictEqual(simple('crash\nReply', 'the conversion ended with no result') as never);
  });

  const absent = (): BodyChild => {
    throw new Error('no such file');
  };

  const saying = (line: string): BodyChild => ({ ...noText, next: async () => line });

  it.each([
    ['that ends at once', () => noText],
    ['that is another one and prints its usage', () => saying('unknown command')],
    ['that prints JSON and is not ready', () => saying('{"ready":"no"}')],
    ['that does not start', absent],
  ])('with a program %s, the library converts in this process, and no new start is tried', async (_name, program) => {
    let started = 0;
    const command = conversion(createWorld(), 1, () => {
      started += 1;
      return program();
    });

    expect(await command.execute(graph({}), { id: 'a' })).toStrictEqual({ ok: true, value: { text: 'converted here' } });
    expect(await command.execute(graph({}), { id: 'b' })).toStrictEqual({ ok: true, value: { text: 'converted here' } });
    expect(started).toBe(1);
  });

  it('with no program, only the work that a mail makes decides: its size, two times over for each table around a table', async () => {
    const reading: MarcelCommand = {
      execute: async (given, params) => {
        const { get } = given as { readonly get: (path: string) => ReturnType<MarcelCommand['execute']> };
        return get(`/messages/${params['id']}`);
      },
    };
    const command = createBodyConversion({ start: absent, timeoutMs: LIMIT_MS, places: 1 }).stoppable('convert-mail-to-markdown', reading);
    // Twenty tables deep, a mail of 476 characters is the last one that is converted.
    const sized = (characters: number): string => `${'<table>'.repeat(20)}${'</table>'.repeat(20)}`.padEnd(characters, 'x');
    const isSimple = async (html: string): Promise<boolean> => {
      const done = await command.execute(graph({ a: html }), { id: 'a' });
      return done.ok && (done.value as { readonly simplified?: boolean }).simplified === true;
    };

    expect([await isSimple(sized(476)), await isSimple(sized(477)), await isSimple('x'.repeat(1_000_000))]).toStrictEqual([false, true, false]);
  });
});
