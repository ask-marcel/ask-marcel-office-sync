// The plain text of a message whose conversion takes too long. Every step reads the HTML one time from its start to its end, so
// this is quick for each size and for each depth of tables.

// What stands in these is no text of the message.
const UNREAD = /^(?:head|script|style|title)$/;
// What ends a line of the text.
const LINE_ENDS: ReadonlySet<string> = new Set(
  'address article blockquote br dd div dl dt footer form h1 h2 h3 h4 h5 h6 header hr li ol p pre section table tbody tr ul'.split(' ')
);
const CELLS = /^(?:td|th)$/;
const TAG_NAME = /^<\/?([a-z][a-z\d]*)/i;
// No name of a tag is longer than this.
const NAME_ROOM = 20;

const NAMED: Readonly<Partial<Record<string, string>>> = {
  amp: '&',
  apos: "'",
  gt: '>',
  hellip: '…',
  laquo: '«',
  ldquo: '“',
  lsquo: '‘',
  lt: '<',
  mdash: '—',
  nbsp: ' ',
  ndash: '–',
  quot: '"',
  raquo: '»',
  rdquo: '”',
  rsquo: '’',
};
const ENTITY = /&(#\d{1,7}|#x[\da-f]{1,6}|[a-z]{2,8});/gi;
const LAST_CODE_POINT = 0x10_ff_ff;

const characterOf = (whole: string, name: string): string => {
  if (!name.startsWith('#')) return NAMED[name.toLowerCase()] ?? whole;
  const code = /^#x/i.test(name) ? Number.parseInt(name.slice(2), 16) : Number(name.slice(1));
  return code <= LAST_CODE_POINT ? String.fromCodePoint(code) : whole;
};

const spaceFor = (name: string): string => {
  if (LINE_ENDS.has(name)) return '\n';
  return CELLS.test(name) ? ' ' : '';
};

type Tag = { readonly end: number; readonly shown: string };

// The end of what begins at `open`, or nothing when it has no end: then no text follows.
const after = (html: string, sign: string, open: number): number | undefined => {
  const at = html.indexOf(sign, open);
  return at < 0 ? undefined : at + sign.length;
};

const tagAt = (html: string, lower: string, open: number): Tag | undefined => {
  if (html.startsWith('<!--', open)) return tagEnding(after(html, '-->', open), '');
  const name = TAG_NAME.exec(lower.slice(open, open + NAME_ROOM))?.[1];
  if (name === undefined) return /^<[!?/]/.test(html.slice(open, open + 2)) ? tagEnding(after(html, '>', open), '') : { end: open + 1, shown: '<' };
  if (!UNREAD.test(name) || lower.startsWith('</', open)) return tagEnding(after(html, '>', open), spaceFor(name));
  const closing = after(lower, `</${name}`, open);
  return closing === undefined ? undefined : tagEnding(after(html, '>', closing), '\n');
};

const tagEnding = (end: number | undefined, shown: string): Tag | undefined => (end === undefined ? undefined : { end, shown });

const withoutTags = (html: string): string => {
  // Only the letters of a tag: the small form of some others is longer, and each place would then be wrong.
  const lower = html.replaceAll(/[A-Z]+/g, (letters) => letters.toLowerCase());
  const parts: string[] = [];
  let at = 0;
  for (let open = html.indexOf('<'); open >= 0; open = html.indexOf('<', at)) {
    const tag = tagAt(html, lower, open);
    parts.push(html.slice(at, open).replaceAll('\n', ' '));
    if (tag === undefined) return parts.join('');
    parts.push(tag.shown);
    at = tag.end;
  }
  return [...parts, html.slice(at).replaceAll('\n', ' ')].join('');
};

// A sign at the start of a line that a note reads as a heading, a quote or a list, and a tag, stay the text they are.
const asText = (line: string): string => line.replaceAll('<', String.raw`\<`).replace(/^(?=[#>+=-])/, '\\');

const linesOf = (text: string): ReadonlyArray<string> =>
  text
    .split('\n')
    .map((line) => line.replaceAll(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0);

// More than any person reads of one message.
const MOST_CHARACTERS = 200_000;
const CUT = '[The rest of this text is left out.]';

const shortened = (text: string): string => (text.length <= MOST_CHARACTERS ? text : `${text.slice(0, MOST_CHARACTERS)}\n\n${CUT}`);

export const plainTextOf = (html: string): string => {
  const lines = linesOf(withoutTags(html).replaceAll(ENTITY, characterOf));
  return shortened(lines.map(asText).join('\n'));
};

// The body that a note gets in place of the converted one. It says so itself, for a person and for an agent.
export const simpleBody = (html: string, why: string): string =>
  [`> This message is not converted in full: ${why}. Here is its plain text, without its tables, links and pictures.`, plainTextOf(html)]
    .filter((part) => part.length > 0)
    .join('\n\n');

const TABLE_TAG = /<(\/?)table\b/gi;

// How deep the tables of a message stand in each other: what makes a conversion slow.
export const tableDepth = (html: string): number => {
  let [depth, deepest] = [0, 0];
  for (const [, closing] of html.matchAll(TABLE_TAG)) {
    depth = closing === '/' ? Math.max(0, depth - 1) : depth + 1;
    deepest = Math.max(deepest, depth);
  }
  return deepest;
};
