import { describe, expect, it } from 'bun:test';
import { LIST, SENDER, createLeftOutWorld, wikiMail } from '../test-helpers/left-out-world.ts';

const [m1, m2, m3] = [wikiMail('m1'), wikiMail('m2'), wikiMail('m3')];
const jane = wikiMail('m2', { from: { name: 'Jane', address: 'jane@contoso.com' } });
const SENTENCE = '_Left out: the text and the files of this mail are not copied._';

const textsAsked = (asked: ReadonlyArray<string>): ReadonlyArray<string> => asked.filter((call) => /^(?:body|attachments|links)/.test(call));

describe('a mailbox with a sender left out', () => {
  it('lists each new mail with its sender, its subject and its date, and asks for no text and no file', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);

    const { run, asked, changes } = await world.sync([{ ...m1, hasAttachments: true }, m2], [m1, m2]);

    expect(textsAsked(asked)).toStrictEqual([]);
    expect(asked.filter((call) => call.startsWith('conversation:'))).toEqual(['conversation:conv-1']);
    expect(run).toMatchObject({ ok: true, value: { summary: { converted: 1, failed: 0 } } });
    expect(world.note()).toContain('## 2027-01-03 09:00 — Wiki\n\nfrom wiki@contoso.com · folder Inbox\n\nmessage_id `m1`');
    expect(world.note()).toContain(`\n\nSubject: Page m1 changed\n\n${SENTENCE}\n\n## `);
    expect(world.note()).not.toContain('body of');
    expect(world.note().indexOf('Page m1')).toBeLessThan(world.note().indexOf('Subject: Page m2'));
    expect(changes).toMatchObject([{ kind: 'added', newMessageIds: ['m1', 'm2'], leftOutMessageIds: ['m1', 'm2'] }]);
    expect(world.files.written.get('kb/Mailbox/_meta/messages.jsonl')).not.toContain('Opening of');
  });

  it('copies the text of another person in the same conversation, in its place', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);

    const { asked } = await world.sync([m3, jane, m1], [m1, jane, m3]);

    expect(textsAsked(asked)).toEqual(['body:m2']);
    const places = ['Page m1 changed\n\n_Left', 'body of m2', 'Page m3 changed\n\n_Left'].map((text) => world.note().indexOf(text));
    expect(places).toEqual(places.toSorted((left, right) => left - right));
    expect(places).not.toContain(-1);
  });

  it('keeps the text that the copy has, when a new mail comes that gets none', async () => {
    const world = createLeftOutWorld();
    await world.sync([m1], [m1]);
    world.leaveOut(SENDER);

    const { changes } = await world.sync([m1, m2], [m2]);

    expect(world.note()).toContain('body of m1');
    expect(world.note()).not.toContain('body of m2');
    expect(changes).toMatchObject([{ kind: 'updated', newMessageIds: ['m2'], leftOutMessageIds: ['m2'] }]);
  });

  it('tells a move and a read mark as for each other mail, and still asks for no text', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);
    await world.sync([{ ...m1, isRead: false }], [{ ...m1, isRead: false }]);
    const moved = { ...m1, id: 'm1-moved', folderId: 'archive', isRead: true };

    const { asked, changes } = await world.sync([moved], [moved]);

    expect(textsAsked(asked)).toStrictEqual([]);
    expect(changes.map(({ kind, what }) => [kind, what])).toEqual([
      ['updated', ['read']],
      ['moved', ['folder']],
    ]);
    expect(world.note()).toContain(SENTENCE);
  });

  it('a subject that looks like a picture or a link to a file brings no file', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);
    const tricky = { ...m1, subject: '[inline image: a.png] https://contoso.sharepoint.com/sites/x/a.docx' };

    expect(textsAsked((await world.sync([tricky], [tricky])).asked)).toStrictEqual([]);
  });

  it('the mail of a conversation that is left out has no text, whoever wrote it', async () => {
    const world = createLeftOutWorld();
    await world.sync([m1], [m1]);
    const threadId = Object.keys(world.state().threads)[0] ?? '';
    world.leaveOut({ kind: 'conversation', threadId, subject: '', since: '' });

    const { asked } = await world.sync([m1, jane], [jane]);

    expect(textsAsked(asked)).toEqual(['body:m1']);
  });
});

describe('a list that cannot be read', () => {
  it('never stops new mail: it is copied with its text, the run says so, and an old mail stays without one', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);
    await world.sync([m1], [m1]);
    world.files.written.set(LIST, '{');

    const { run, asked, logger } = await world.sync([m1, m2], [m2]);

    expect(textsAsked(asked)).toEqual(['body:m2']);
    expect(run).toMatchObject({ ok: true, value: { summary: { converted: 1, failed: 1 }, notes: { failed: [{ path: '.left-out.json' }] } } });
    expect(logger.calls).toContainEqual(expect.objectContaining({ event: 'left-out.unread' }));
  });

  it('does not fetch the texts of before', async () => {
    const world = createLeftOutWorld();
    world.leaveOut(SENDER);
    await world.sync([m1], [m1]);
    world.files.written.set(LIST, '{"version":2}');

    expect((await world.sync([m1], [])).asked).not.toContain('conversation:conv-1');
  });
});
