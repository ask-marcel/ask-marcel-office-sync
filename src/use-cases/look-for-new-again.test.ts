import { describe, expect, it } from 'bun:test';
import { parseChosen } from '../domain/chosen-sources.ts';
import { FIRST, NEW_TEAM, SITE_URL, STORE, afterFirst, day, item, lookAt, lookWith, newOn, openWith, site, synced } from '../test-helpers/look-for-new-harness.ts';

const CHOSEN = 'kb/.chosen-sources.json';
const NO_SITE_YET = { ...NEW_TEAM, siteUrls: FIRST.siteUrls };
const INDEXED = {
  ...NEW_TEAM,
  sites: [...(FIRST.sites ?? []), site('s3', SITE_URL)],
};

describe('a team or a group whose site is made later', () => {
  it('waits one look for the site, and is then one entry with it', async () => {
    const files = await afterFirst();
    // The index can name the site before the team knows it.
    const early = await lookAt(files, day(2), {
      ...INDEXED,
      siteUrls: FIRST.siteUrls,
    });
    expect(early.sources).toMatchObject({
      new: [],
      waiting: [{ id: 't3' }],
      nextLookAt: day(2, '14:00:00'),
    });

    const { sources } = await lookAt(files, day(3), INDEXED);

    expect(sources?.waiting).toHaveLength(0);
    expect(sources?.new).toMatchObject([
      {
        kind: 'team',
        id: 't3',
        copy: ['--team', 't3', '--site-url', SITE_URL],
      },
    ]);
    expect(sources?.new).toHaveLength(1);
  });

  it('is named without a site at the second look, and gets the site when it comes', async () => {
    const files = await afterFirst();
    await lookAt(files, day(2), NO_SITE_YET);

    expect(await newOn(files, 3, NO_SITE_YET)).toMatchObject([{ id: 't3', copy: ['--team', 't3'] }]);
    const last = await newOn(files, 4, INDEXED);
    expect(last.map(({ id, copy }) => [id, copy])).toEqual([['t3', ['--team', 't3', '--site-url', SITE_URL]]]);
  });

  it('is not news when the group was left out before', async () => {
    const open = openWith({
      siteUrls: { ...FIRST.siteUrls, g1: SITE_URL },
      sites: [...(FIRST.sites ?? []), site('sg', SITE_URL)],
    });

    expect(await newOn(await afterFirst(), 2, open)).toHaveLength(0);
  });
});

describe('the site of a team or a group that is copied already', () => {
  const COPIED = {
    ...STORE,
    sources: [...(STORE.sources ?? []), synced('group', 'g1')],
  };
  const LATE = 'https://contoso.sharepoint.com/sites/late';

  it.each(['t1', 'g1'])('is offered when it comes, as one entry with %s, until it is copied', async (id) => {
    const files = await afterFirst();
    const open = openWith({
      siteUrls: { ...FIRST.siteUrls, [id]: LATE },
      sites: [...(FIRST.sites ?? []), site('late', LATE)],
    });

    const { sources } = await lookAt(files, day(2), open, COPIED);
    expect(sources?.new).toMatchObject([{ id, siteUrl: LATE, firstSeen: day(2), copy: ['--site-url', LATE] }]);
    expect(sources?.known.some((seen) => seen.id === id)).toBe(false);
    expect(sources?.addresses[id]).toBe(LATE);
    expect(await newOn(files, 3, open, COPIED)).toMatchObject([{ id, firstSeen: day(2), copy: ['--site-url', LATE] }]);
    const whole = {
      ...COPIED,
      sources: [...COPIED.sources, synced('site', 'late', LATE)],
    };
    expect(await newOn(files, 4, open, whole)).toHaveLength(0);
  });
});

describe('the late site of a copied team, in a look in which the teams fail', () => {
  it('is no entry of its own then, and is offered by the next look', async () => {
    const files = await afterFirst();
    const url = 'https://contoso.sharepoint.com/sites/late';
    const open = openWith({ siteUrls: { ...FIRST.siteUrls, t1: url }, sites: [...(FIRST.sites ?? []), site('late', url)] });

    expect(await newOn(files, 2, { ...open, failing: ['teams'] })).toHaveLength(0);
    expect(await newOn(files, 3, open)).toMatchObject([{ kind: 'team', id: 't1', copy: ['--site-url', url] }]);
  });
});

describe('a look in which the teams give no answer before its end', () => {
  it('does not name a team a second time as a group', async () => {
    const files = await afterFirst();
    await lookAt(files, day(2), NEW_TEAM);
    const { look, calls } = lookWith(files, day(3), { ...NEW_TEAM, hanging: ['teams'] }, STORE, async () => {
      while (!calls.includes('groups')) await Bun.sleep(1);
      await Bun.sleep(5);
    });
    const seen = await look.ask({ concurrency: 2 });

    const sources = seen === undefined ? undefined : await look.keep(seen);
    expect(sources?.new.map(({ kind, id }) => [kind, id])).toEqual([['team', 't3']]);
  });
});

describe('a team that is taken out and chosen again', () => {
  const MORE = openWith({
    channels: { t1: [item('c1'), item('c2'), item('private')] },
  });
  const WITHOUT = {
    ...STORE,
    sources: [synced('site', 's1', site('s1').webUrl)],
    channels: [],
  };

  it('leaves out the channel that was made in between', async () => {
    const files = await afterFirst();
    await lookAt(files, day(2), FIRST, WITHOUT);

    const { sources } = await lookAt(files, day(20), MORE);

    expect([sources?.new, sources?.joined]).toEqual([[], []]);
    expect(files.written.has(CHOSEN)).toBe(false);
  });

  it.each([
    ['a library', { libraries: { s1: [item('d1'), item('d2'), item('later')] } }],
    ['a notebook', { notebooks: { ...FIRST.notebooks, s1: [item('n1'), item('later')] } }],
  ])('leaves out %s of a site that was out in between', async (_, more) => {
    const files = await afterFirst();
    await lookAt(files, day(2), FIRST, { sources: [synced('team', 't1')], channels: ['c1'] });

    expect((await lookAt(files, day(20), openWith(more))).sources).toMatchObject({ new: [], joined: [] });
  });

  it('is not chosen again by a channel that could not join before', async () => {
    const files = await afterFirst();
    await files.writeText(CHOSEN, '{');
    expect((await newOn(files, 2, MORE)).map(({ id }) => id)).toEqual(['private']);
    await files.writeText(CHOSEN, JSON.stringify({ version: 1, sources: [], asked: [] }));

    // The groups give no answer, so nobody can tell from them what is gone.
    const { sources } = await lookAt(files, day(3), { ...MORE, failing: ['groups'] }, WITHOUT);

    expect([sources?.new, sources?.joined]).toEqual([[], []]);
    expect(parseChosen(files.written.get(CHOSEN) ?? '')).toMatchObject({
      value: { sources: [] },
    });
  });
});

describe('what the person asked for by address', () => {
  it('is not new while the knowledge base does not hold it', async () => {
    const files = await afterFirst();
    const asked = [
      {
        kind: 'site',
        name: 'Name of s4',
        ask: { siteUrl: site('s4').webUrl },
        since: day(1).slice(0, 10),
      },
    ];
    await files.writeText(CHOSEN, JSON.stringify({ version: 1, sources: [], asked }));

    expect(await newOn(files, 2, openWith({ sites: [...(FIRST.sites ?? []), site('s4'), site('s5')] }))).toMatchObject([{ id: 's5' }]);
  });
});
