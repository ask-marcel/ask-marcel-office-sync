import { describe, expect, it } from 'bun:test';
import { createBodyConversion } from './convert-body.ts';
import type { BodyChild } from './convert-body.ts';
import type { MarcelCall, MarcelCommand } from './drive-reader-marcel.ts';
import { createTeamReaderFromCall } from './team-reader-marcel.ts';

const COMMAND = 'convert-team-channel-message-to-markdown';
const LIMIT_MS = 40;

type Answer = Awaited<ReturnType<MarcelCommand['execute']>>;
type Graph = { readonly get: (path: string) => Promise<Answer> };

// A post as the library reads it: the post, and then its replies. A refused read of the replies is only a note.
const renderPost = async (graph: Graph, { messageId = '' }: Record<string, string>): Promise<Answer> => {
  const root = await graph.get(messageId);
  if (!root.ok) return root;
  const replies = await graph.get(`${messageId}/replies`);
  return {
    ok: true,
    value: { text: `converted ${JSON.stringify([root.value, replies.ok && replies.value])}`, ...(replies.ok ? {} : { note: `replies fetch failed (${replies.error.message})` }) },
  };
};

// The program: the same command, which asks through lines. It never ends for a post that is in `endless`.
const program = (endless: ReadonlyArray<string>): BodyChild => {
  const lines: string[] = ['{"ready":true}'];
  const waiting: Array<(line: string) => void> = [];
  const write = (line: string): void => {
    const next = waiting.shift();
    if (next === undefined) lines.push(line);
    else next(line);
  };
  const answers: Array<(answer: Answer) => void> = [];
  const get = async (path: string): Promise<Answer> => {
    write(JSON.stringify({ ask: 'get', args: [path] }));
    return new Promise((resolve) => answers.push(resolve));
  };
  return {
    next: async () => lines.shift() ?? new Promise<string>((resolve) => waiting.push(resolve)),
    say: (line) => {
      const said = JSON.parse(line) as { readonly params?: Record<string, string> } & Answer;
      if (said.params === undefined) answers.shift()?.(said);
      else void renderPost({ get }, said.params).then((done) => (endless.includes(said.params?.['messageId'] ?? '') ? undefined : write(JSON.stringify({ done }))));
    },
    kill: () => undefined,
  };
};

const LARGE = `<p>Report</p><!--${'x'.repeat(120_000)}-->`;

const graphOf = (isRefused: boolean, root = LARGE): unknown => ({
  get: async (path: string): Promise<Answer> => {
    if (!path.endsWith('/replies')) return { ok: true, value: { id: path, body: { content: root } } };
    if (isRefused) return { ok: false, error: { type: 'api_error', message: 'busy' } };
    return { ok: true, value: { value: [{ body: { content: '<p>First reply</p>' } }, { body: { content: '<p>Second reply</p>' } }] } };
  },
});

const missingProgram = (): BodyChild => {
  throw new Error('no program');
};

const conversionOf = (start: () => BodyChild): MarcelCommand =>
  createBodyConversion({ start, timeoutMs: LIMIT_MS, places: 1 }).stoppable(COMMAND, { execute: async (graph, params) => renderPost(graph as Graph, params) });

const textOf = async (command: MarcelCommand, graph: unknown, messageId: string): Promise<unknown> => {
  const answer = await command.execute(graph, { messageId });
  return answer.ok ? answer.value : answer;
};

describe('the plain text of a post that is not converted', () => {
  it('holds the replies too when the post took too long, and when it is like one that did', async () => {
    const command = conversionOf(() => program(['slow']));

    for (const id of ['slow', 'like']) {
      const text = JSON.stringify(await textOf(command, graphOf(false), id));
      expect(text).toContain('Report');
      expect(text).toContain('First reply');
      expect(text).toContain('Second reply');
      expect(text).not.toContain('converted [');
    }
  });

  it('holds the replies too when this computer has no program that converts', async () => {
    const deep = `${'<table><tr><td>'.repeat(14)}Report${'</td></tr></table>'.repeat(14)}${' '.repeat(120_000)}`;
    const text = JSON.stringify(await textOf(conversionOf(missingProgram), graphOf(false, deep), 'deep'));

    expect(text).toContain('did not start the program');
    expect(text).toContain('Second reply');
  });

  it('says that its replies were refused', async () => {
    const command = conversionOf(() => program(['slow']));

    expect(await textOf(command, graphOf(true), 'slow')).toMatchObject({ simplified: true, refused: 'busy' });
    expect(await textOf(command, graphOf(true), 'like')).toMatchObject({ simplified: true, refused: 'busy', note: 'replies fetch failed (busy)' });
  });
});

describe('what the reader of a team makes of it', () => {
  const read = async (value: unknown): Promise<unknown> => {
    const call: MarcelCall = async (name) => (name === COMMAND ? { ok: true, value } : { ok: false, error: { kind: 'transient', message: 'busy' } });
    return createTeamReaderFromCall(call).postMarkdown('t', 'c', 'p');
  };
  const plain = { text: 'words', simplified: true, reason: 'it took too long' };

  it('a post with its plain text says why', async () => {
    expect(await read(plain)).toStrictEqual({ ok: true, value: { text: 'words', simple: 'it took too long' } });
    expect(await read({ ...plain, note: 'replies truncated after 10 pages (500 replies rendered); the thread has more' })).toStrictEqual({
      ok: true,
      value: { text: 'words', simple: 'it took too long', newestReplies: 500 },
    });
  });

  it('a post whose replies were refused is never filed without them', async () => {
    expect(await read({ ...plain, refused: 'busy' })).toMatchObject({ ok: false, error: { kind: 'transient' } });
  });
});
