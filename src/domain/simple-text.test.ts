import { describe, expect, it } from 'bun:test';
import { plainTextOf, simpleBody, tableDepth } from './simple-text.ts';

describe('the plain text of a message that takes too long to convert', () => {
  it('a tag that ends a line gives a new line, a cell gives a space, and any other tag gives nothing', () => {
    const html = '<div>Garden <b>pl</b>an</div><table><tr><td>Beds</td><td>12</td></tr><tr><th>Trees</th><th>3</th></tr></table>One<br>Two';

    expect(plainTextOf(html)).toBe('Garden plan\nBeds 12\nTrees 3\nOne\nTwo');
  });

  it('the line breaks of the HTML itself are spaces, and empty lines are left out', () => {
    expect(plainTextOf('<p>One\n  two</p>\n\n<p> </p><p>three\nfour</p>\nfive\nsix')).toBe('One two\nthree four\nfive six');
  });

  it('styles, scripts, the head, the title and comments are no text', () => {
    const html = '<head><title>No</title></head><STYLE type="x">p { color: red }</STYLE><script>if (1 < 2) {}</script><!-- <p>no</p> --><p>Yes</p><title>no</title>';

    expect(plainTextOf(html)).toBe('Yes');
  });

  it.each(['<p>Yes</p><!-- no', '<p>Yes</p><style>no', '<p>Yes</p><style>no</style', '<p>Yes</p><p no', '<p>Yes</p><![no'])('nothing follows what has no end: %s', (html) => {
    expect(plainTextOf(html)).toBe('Yes');
  });

  it('a sign that begins no tag stays, and no tag or sign of a note comes out of the text', () => {
    expect(plainTextOf('<p>2 < 3</p><p># no heading</p><p>&gt; no quote</p><p>- no list</p><p>a &lt;b&gt; - c</p><?xml no?><!doctype no>')).toBe(
      ['2 LT 3', 'BS# no heading', 'BS> no quote', 'BS- no list', 'a LTb> - c']
        .join('\n')
        .replaceAll('LT', String.raw`\<`)
        .replaceAll('BS', '\\')
    );
  });

  it('the entities of HTML are read, and one that is not known stays as it is', () => {
    expect(plainTextOf('Tom &amp; Ann&nbsp;&#8211; &#x41;&#X42; &QUOT;x&quot; &bogus; &#9999999; &#1114111;')).toBe('Tom & Ann – AB "x" &bogus; &#9999999; \u{10FFFF}');
  });

  it('each entity that has a name here gives its sign', () => {
    const names = ['amp', 'apos', 'gt', 'hellip', 'laquo', 'ldquo', 'lsquo', 'mdash', 'ndash', 'quot', 'raquo', 'rdquo', 'rsquo'];

    expect(plainTextOf(names.map((name) => `x&${name};`).join(''))).toBe('x&x\'x>x…x«x“x‘x—x–x"x»x”x’');
    expect(plainTextOf('x&nbsp;y &lt;')).toBe(String.raw`x y \<`);
  });

  it('only the whole name of a tag counts: a header is text, and so is the head of a table', () => {
    expect(plainTextOf('<header>Top</header><table><thead><tr><th>Bed</th></tr></thead></table>')).toBe('Top\nBed');
    expect(plainTextOf('One<style>no</style>two')).toBe('One\ntwo');
    expect(plainTextOf('x<thead>y<math>z<headline>u<subtitle>v')).toBe('xyzuv');
  });

  it('a letter whose small form is longer moves no tag', () => {
    expect(plainTextOf('İİİ<STYLE>no</STYLE><p>İ</p>x')).toBe('İİİ\nİ\nx');
  });

  it('a very long text is cut, and says so', () => {
    expect(plainTextOf('a'.repeat(200_000))).toHaveLength(200_000);
    expect(plainTextOf('a'.repeat(200_001))).toBe(`${'a'.repeat(200_000)}\n\n[The rest of this text is left out.]`);
  });

  it('three megabytes of tables in tables are read in a moment', () => {
    const html = `${'<table><tr><td style="color:red">'.repeat(40_000)}words${'</td></tr></table>'.repeat(40_000)}${'<'.repeat(100_000)}${'<style>'.repeat(10)}`;
    const from = performance.now();

    expect(plainTextOf(html).startsWith('words')).toBe(true);
    expect(performance.now() - from).toBeLessThan(5000);
  });

  it('the body says at its top that it is not converted in full, and why', () => {
    expect(simpleBody('<p>Hello</p>', 'it took too long')).toBe(
      '> This message is not converted in full: it took too long. Here is its plain text, without its tables, links and pictures.\n\nHello'
    );
  });

  it('a message with no words says only that', () => {
    expect(simpleBody('<img>', 'it took too long')).toBe(
      '> This message is not converted in full: it took too long. Here is its plain text, without its tables, links and pictures.'
    );
  });
});

describe('how deep the tables of a message stand in each other', () => {
  it.each([
    ['', 0],
    ['<table></table><TABLE></TABLE>', 1],
    ['<table><tr><td><table><table></table></table></td></tr></table><table></table>', 3],
    ['</table></table><table>', 1],
    ['<tablet><tablet>', 0],
  ])('%s has the depth %d', (html, depth) => {
    expect(tableDepth(html)).toBe(depth);
  });
});
