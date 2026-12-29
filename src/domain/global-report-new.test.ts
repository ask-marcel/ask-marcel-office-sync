import { describe, expect, it } from 'bun:test';
import { renderGlobalReport } from './global-report.ts';
import type { GlobalRun } from './global-report.ts';
import { NOTHING_SEEN } from './new-sources.ts';
import type { NewSource, NewSources } from './new-sources.ts';

const RUN: GlobalRun = {
  at: '2026-12-02T08:00:00Z',
  ran: [{ source: 'Contoso', counts: '1 converted', skipped: [], failed: [], givenUp: [], archived: [] }],
  stale: [{ name: 'Budget', lastRun: '2026-12-01' }],
  stopped: undefined,
};
const FAIR: NewSources = {
  ...NOTHING_SEEN,
  lookedAt: 'later',
  new: [{ kind: 'site', id: 's9', name: 'Fair', siteUrl: 'https://contoso.sharepoint.com/sites/fair', firstSeen: '' }],
};

describe('the new sources in the report of a run', () => {
  it('come before the sources that did not run', () => {
    const report = renderGlobalReport({ ...RUN, newSources: FAIR });

    expect(report).toContain('\n- Site: Fair\n\n## ');
    expect(report.indexOf('## New, not copied')).toBeLessThan(report.indexOf('Budget'));
  });

  it('are not there when nothing is new', () => {
    expect(renderGlobalReport({ ...RUN, newSources: NOTHING_SEEN })).toBe(renderGlobalReport(RUN));
  });

  it('names a part that joined in the run after its look, and not later', () => {
    const joined = [{ kind: 'channel' as const, id: 'c3', name: 'Fairs', parent: { kind: 'team' as const, id: 't1', name: 'Sales' }, firstSeen: 'later' }];
    const report = renderGlobalReport({ ...RUN, newSources: { ...NOTHING_SEEN, lookedAt: 'later', joined } });

    expect(report).toContain('\n## New in what you copy\n\nNew since the last look in a team or a site that you copy. An update copies them too.\n\n- Channel');
    expect(report).toContain('\n- Channel: Fairs (Sales)\n');
    expect(report).not.toContain('## New, not copied');
    expect(renderGlobalReport({ ...RUN, newSources: { ...NOTHING_SEEN, lookedAt: 'next', joined } })).toBe(renderGlobalReport(RUN));
  });

  it('has one line for each kind, with the site that comes with it and what it is in', () => {
    const one = (kind: NewSource['kind'], more: Partial<NewSource> = {}): NewSource => ({ kind, id: kind, name: `My ${kind}`, firstSeen: '', ...more });
    const siteUrl = 'https://contoso.sharepoint.com/sites/fair';
    const parent = { kind: 'team' as const, id: 't1', name: 'Sales' };
    const sources = [one('team', { siteUrl }), one('group'), one('site', { siteUrl }), one('channel', { parent }), one('plan'), one('library', { parent }), one('notebook')];
    const report = renderGlobalReport({ ...RUN, newSources: { ...NOTHING_SEEN, lookedAt: 'later', new: sources, waiting: [one('group')] } });

    expect(report.split('## New, not copied\n')[1]?.split('\n## ')[0]).toBe(
      [
        '',
        'You can open these since the first look for new sources, and they are not copied.',
        '',
        '- Team: My team, with its site',
        '- Group inbox: My group',
        '- Site: My site',
        '- Channel: My channel (Sales)',
        '- Plan: My plan',
        '- Library: My library (Sales)',
        '- Notebook: My notebook',
        '',
        'You can open these too. Each one waits for the next look, because Microsoft did not say yet which site it has.',
        '',
        '- Group inbox: My group',
        '',
      ].join('\n')
    );
  });

  it('says of a team that is copied that only its site is not', () => {
    const siteUrl = 'https://contoso.sharepoint.com/sites/fair';
    const half: NewSource = { kind: 'team', id: 't1', name: 'Sales', siteUrl, firstSeen: '', copy: ['--site-url', siteUrl] };

    expect(renderGlobalReport({ ...RUN, newSources: { ...FAIR, new: [half] } })).toContain('\n- Team: Sales, only its site is not copied\n');
  });

  it('gives only the number after the first look, and no number when everything is copied', () => {
    const sectionOf = (notCopied: number, failed: NewSources['failed'] = []): string | undefined => {
      const report = renderGlobalReport({ ...RUN, newSources: { ...NOTHING_SEEN, lookedAt: 'first', firstLook: { at: 'first', notCopied }, failed } });
      return report.split('## New, not copied\n')[1]?.split('\n## ')[0];
    };
    const rest = 'not copied. Each source that is new from now on gets a line here.';

    expect(sectionOf(0)).toBeUndefined();
    expect(sectionOf(1)).toBe(`\n1 source that you can open is ${rest}\n`);
    expect(sectionOf(2, ['plan', 'site'])).toBe(`\n2 sources that you can open are ${rest} Microsoft gave no full list for: plan, site.\n`);
  });
});
