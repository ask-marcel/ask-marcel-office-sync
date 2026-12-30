import { simpleBody, tableDepth } from '../domain/simple-text.ts';
import type { Result } from '../domain/result.ts';
import { err, ok } from '../domain/result.ts';
import { formatError } from '../domain/utilities/format-error.ts';
import type { GraphErrorShape, MarcelCommand } from './drive-reader-marcel.ts';
import { flushed, linesOf } from './lines-of.ts';

// The library converts the body of a message in the process that asks, in one piece of work that no timer of this process can end.
// Tables in tables double that work at each level, so one automatic mail can take hours: the run stood still on it, brought no
// other mail, and each new run began with it again. The command runs in a program of its own (`body-child.ts`), which the run
// stops when it takes too long. The text is not lost: the message then gets its plain text. That program stays for the next
// message, since a start for each one would cost more than the conversion.
export type BodyChild = {
  // The next line it wrote, or nothing when it ended.
  readonly next: () => Promise<string | undefined>;
  readonly say: (line: string) => void;
  readonly kill: () => void;
};

export type BodyConversionOptions = {
  readonly start: () => BodyChild;
  // How long the conversion of one message can take, without the time of its calls to Microsoft.
  readonly timeoutMs: number;
  // How many messages are converted at the same time. One slow message holds one place, and not the messages beside it.
  readonly places: number;
  // Told of a message that got its plain text only: sizes, and no word of it.
  readonly told?: (facts: { readonly characters: number; readonly tableDepth: number; readonly cause: Cause }) => void;
  // Told one time in a run, when this installation has no program that converts: each message is then converted in this process.
  readonly missing?: () => void;
};

type Cause = 'too-long' | 'like-one-before' | 'ended' | 'no-program';

type Answer = Result<unknown, GraphErrorShape>;

type Asked = { readonly command: string; readonly params: Record<string, string> };

const methodsOf = (graph: unknown): ReadonlyArray<string> => (isRecord(graph) ? Object.keys(graph).filter((name) => typeof graph[name] === 'function') : []);

const LATE = Symbol('late');

// The program starts in less than a second. A computer that is busy with something else gets this long.
const START_MS = 60_000;

const within = async <T>(work: Promise<T>, limitMs: number): Promise<T | typeof LATE> => {
  const { promise: late, resolve } = Promise.withResolvers<typeof LATE>();
  const timer = setTimeout(() => resolve(LATE), limitMs);
  const first = await Promise.race([work, late]);
  clearTimeout(timer);
  return first;
};

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === 'object' && value !== null;

// A line that is none of ours is something that the library printed.
const partOf = (line: string): Readonly<Record<string, unknown>> => {
  try {
    const value: unknown = JSON.parse(line);
    return isRecord(value) ? value : {};
  } catch {
    return {};
  }
};

// The HTML of a message, and of each one in a list of them: a post comes with its replies.
const bodiesIn = (value: unknown): ReadonlyArray<string> => {
  if (!isRecord(value)) return [];
  const { body, value: list } = value;
  const own = isRecord(body) && typeof body['content'] === 'string' ? [body['content']] : [];
  return [...own, ...(Array.isArray(list) ? list.flatMap(bodiesIn) : [])];
};

// The same answer with no HTML in it, so that the command reads what is left of a post and has nothing to convert.
const withoutBodies = (value: unknown): unknown => {
  if (!isRecord(value)) return value;
  const { body, value: list } = value;
  return { ...value, ...(isRecord(body) ? { body: { ...body, content: '' } } : {}), ...(Array.isArray(list) ? { value: list.map(withoutBodies) } : {}) };
};

// The command that asks for more than one part of its message: the post, and then its replies.
const IN_PARTS = 'convert-team-channel-message-to-markdown';

type Size = { readonly characters: number; readonly depth: number };

// A message at least half as large as one that took too long, with tables as deep, takes too long as well: it is not tried in the
// same run. An automatic mail comes in hundreds, and trying each one would take the whole run.
const isLike = (size: Size, slow: Size): boolean => size.characters * 2 >= slow.characters && size.depth >= slow.depth;

// Each level of tables in tables doubles the work. At this much work the library took about five seconds on a fast computer: more
// than that is never converted in this process, where nothing can stop it.
const MOST_WORK_HERE = 500_000_000;

const isHeavy = ({ characters, depth }: Size): boolean => characters * 2 ** depth > MOST_WORK_HERE;

// A smaller message than this does not take long by itself: the computer was asleep, or something ended the program. It says nothing
// of the messages like it.
const LARGE = 100_000;

const isLarge = (size: Size): boolean => size.characters >= LARGE || isHeavy(size);

// What a command of the library answers: a text, or an error. Anything else is no answer, and never the text of a message.
const isAnswer = (done: unknown): done is Answer => {
  if (!isRecord(done)) return false;
  return done['ok'] === true ? isRecord(done['value']) && typeof done['value']['text'] === 'string' : done['ok'] === false && isRecord(done['error']);
};

// What the command says of the parts it read, as that some replies are missing.
const noteOf = (done: unknown): unknown => (isRecord(done) && isRecord(done['value']) ? done['value']['note'] : undefined);

// What one command read of its message so far.
// `refused` is the answer that a part of it got in place of its text.
type Read = { readonly bodies: string[]; readonly size: () => Size; readonly isInParts: boolean; isLeft: boolean; refused?: string };

const createRead = (command: string): Read => {
  const bodies: string[] = [];
  return {
    isLeft: false,
    isInParts: command === IN_PARTS,
    bodies,
    size: () => ({ characters: bodies.reduce((sum, html) => sum + html.length, 0), depth: Math.max(0, ...bodies.map(tableDepth)) }),
  };
};

const NOT_ASKED: Answer = err({ type: 'api_error', message: 'not converted' });

// Keeps what an answer brought, and gives what the command gets of it. For a message that is left, that is nothing to convert.
const taken = (read: Read, answer: Answer, isLeft: (read: Read) => boolean): Answer => {
  if (answer.ok) read.bodies.push(...bodiesIn(answer.value));
  else read.refused = answer.error.message;
  read.isLeft ||= isLeft(read);
  if (!read.isLeft) return answer;
  if (!read.isInParts) return NOT_ASKED;
  return answer.ok ? ok(withoutBodies(answer.value)) : answer;
};

type Lane = { child?: BodyChild; busy: boolean };

export type BodyConversion = { readonly stoppable: (name: string, command: MarcelCommand) => MarcelCommand };

export const createBodyConversion = ({ start, timeoutMs, places, told, missing }: BodyConversionOptions): BodyConversion => {
  const lanes: Lane[] = Array.from({ length: places }, () => ({ busy: false }));
  const waiting: Array<() => void> = [];
  const slow: Size[] = [];
  let canStart = true;

  const noProgram = (): void => {
    if (canStart) missing?.();
    canStart = false;
  };

  const lane = async (): Promise<Lane> => {
    for (;;) {
      const free = lanes.find((one) => !one.busy);
      if (free !== undefined) {
        free.busy = true;
        return free;
      }
      await new Promise<void>((resolve) => waiting.push(resolve));
    }
  };

  const stopped = (own: Lane): undefined => {
    own.child?.kill();
    own.child = undefined;
  };

  // The program of a lane, started when there is none. Nothing when this computer does not start it: it is then not tried again, and
  // the library converts in this process what it can convert fast.
  const childOf = async (own: Lane): Promise<BodyChild | undefined> => {
    if (own.child !== undefined || !canStart) return own.child;
    try {
      own.child = start();
      const ready = await within(own.child.next(), START_MS);
      if (typeof ready === 'string' && partOf(ready)['ready'] === true) return own.child;
    } catch {
      // The same as a program that ends at once, or that is another program and says something else.
    }
    noProgram();
    return stopped(own);
  };

  const reasonOf = (cause: Cause): string => {
    if (cause === 'ended') return 'the conversion ended with no result';
    if (cause === 'no-program') return 'it is too large to convert, because this computer did not start the program for it';
    const limit = `took longer than ${timeoutMs / 1000} s`;
    return cause === 'too-long' ? `the conversion ${limit}` : `the conversion of a message like it ${limit}`;
  };

  // `note` is what the command said of the parts it read.
  const plain = (read: Read, cause: Cause, note?: unknown): Answer => {
    const [size, reason] = [read.size(), reasonOf(cause)];
    told?.({ characters: size.characters, tableDepth: size.depth, cause });
    const parts = { ...(note === undefined ? {} : { note }), ...(read.refused === undefined ? {} : { refused: read.refused }) };
    return ok({ contentType: 'text/markdown', text: simpleBody(read.bodies.join('\n'), reason), simplified: true, reason, ...parts });
  };

  // The program that holds a message which does not end goes, and with it that work.
  const ended = (own: Lane, read: Read, cause: Cause): Answer => {
    stopped(own);
    if (isLarge(read.size())) slow.push(read.size());
    return plain(read, cause);
  };

  const isSlow = (read: Read): boolean => slow.length > 0 && slow.some((one) => isLike(read.size(), one));

  // Answers one call of the command. Once the message is like a slow one, there is nothing to convert: the command ends soon, and the
  // program stays for the next message.
  const answered = async (graph: unknown, read: Read, line: Readonly<Record<string, unknown>>): Promise<Answer> => {
    const { ask, args } = line;
    return taken(read, await answerOf(graph, String(ask), Array.isArray(args) ? args : []), isSlow);
  };

  // What a program that ended, that took too long or that answered nonsense leaves of a message: its plain text. Nothing when the
  // message deserves another program: it was not read, so there is no text to keep, or it is a small one on its first try.
  const leftOf = (own: Lane, read: Read, cause: Cause, isLast: boolean): Answer | undefined =>
    read.bodies.length === 0 || (!isLast && !isLarge(read.size())) ? stopped(own) : ended(own, read, cause);

  const doneOf = (own: Lane, read: Read, done: unknown, isLast: boolean): Answer | undefined => {
    if (read.isLeft) return plain(read, 'like-one-before', noteOf(done));
    return isAnswer(done) ? done : leftOf(own, read, 'ended', isLast);
  };

  const converted = async (own: Lane, child: BodyChild, graph: unknown, asked: Asked, isLast: boolean): Promise<Answer | undefined> => {
    const read = createRead(asked.command);
    child.say(JSON.stringify({ ...asked, methods: methodsOf(graph) }));
    for (;;) {
      const line = await within(child.next(), timeoutMs);
      if (line === LATE) return leftOf(own, read, 'too-long', isLast);
      if (line === undefined) return leftOf(own, read, 'ended', isLast);
      const part = partOf(line);
      if ('done' in part) return doneOf(own, read, part['done'], isLast);
      if ('ask' in part) child.say(JSON.stringify(await answered(graph, read, part)));
    }
  };

  const convertedHere = async (given: MarcelCommand, graph: unknown, { command, params }: Asked): Promise<Answer> => {
    const read = createRead(command);
    const looking = async (method: string, args: ReadonlyArray<unknown>): Promise<Answer> => taken(read, await answerOf(graph, method, args), ({ size }) => isHeavy(size()));
    const looked = Object.fromEntries(methodsOf(graph).map((method) => [method, async (...args: ReadonlyArray<unknown>) => looking(method, args)]));
    const done = await given.execute(looked, params);
    return read.isLeft ? plain(read, 'no-program', noteOf(done)) : done;
  };

  // Two programs at most for one message. When neither gave an answer, this computer has no program for it.
  const convertedIn = async (own: Lane, graph: unknown, asked: Asked): Promise<Answer | undefined> => {
    for (const isLast of [false, true]) {
      const child = await childOf(own);
      const done = child === undefined ? undefined : await converted(own, child, graph, asked, isLast);
      if (done !== undefined) return done;
    }
    noProgram();
    return undefined;
  };

  return {
    stoppable: (command, given) => ({
      ...given,
      execute: async (graph, params) => {
        const own = await lane();
        try {
          return (await convertedIn(own, graph, { command, params })) ?? (await convertedHere(given, graph, { command, params }));
        } finally {
          own.busy = false;
          waiting.shift()?.();
        }
      },
    }),
  };
};

const answerOf = async (graph: unknown, method: string, args: ReadonlyArray<unknown>): Promise<Answer> => {
  try {
    const call = (graph as Readonly<Record<string, (...given: ReadonlyArray<unknown>) => Promise<Answer>>>)[method];
    return call === undefined ? err({ type: 'api_error', message: `the library asked for ${method}` }) : await call(...args);
  } catch (error) {
    return err({ type: 'api_error', message: formatError(error) });
  }
};

// A package that holds this tool in one file has no file to start. Before it loads this tool, it says how it starts itself as that
// program, and there it calls `runBodyChild` (`body-child.ts`). Each word is one argument, so a path can hold spaces.
type Packed = { readonly askMarcelSyncBodyChild?: ReadonlyArray<string> };

export const bodyProgram = (packed: Packed = globalThis as Packed): ReadonlyArray<string> =>
  packed.askMarcelSyncBodyChild ?? [process.execPath, `${import.meta.dir}/body-child.ts`];

export const startBodyChild = (): BodyChild => {
  const child = Bun.spawn([...bodyProgram()], { env: process.env, stdin: 'pipe', stdout: 'pipe', stderr: 'ignore', windowsHide: true });
  // A run that ended is not held open by a program that waits for its next message.
  child.unref();
  const lines = linesOf(child.stdout);
  return {
    next: async () => {
      const line = await lines.next();
      return line.done === true ? undefined : line.value;
    },
    say: (line) => {
      child.stdin.write(`${line}\n`);
      void flushed(child.stdin);
    },
    kill: () => child.kill('SIGKILL'),
  };
};
