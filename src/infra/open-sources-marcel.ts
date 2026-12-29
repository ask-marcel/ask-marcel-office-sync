import { parseNotebook } from '../domain/onenote.ts';
import { parsePlan } from '../domain/planner.ts';
import { err, ok } from '../domain/result.ts';
import { siteUrlOfLibrary } from '../domain/shared-site.ts';
import type { OpenItem, OpenPlan, OpenSourcesError, OpenSourcesReader } from '../use-cases/ports/open-sources-reader.ts';
import { toSite } from './drive-reader-marcel.ts';
import type { MarcelCall } from './drive-reader-marcel.ts';
import { everyEntry } from './every-page.ts';
import { groupOf } from './group-reader-marcel.ts';
import { listOf, readString } from './mail-reader-marcel.ts';

const named = (raw: unknown, key: string): OpenItem | undefined => {
  const id = readString(raw, 'id');
  return id === undefined ? undefined : { id, name: readString(raw, key) ?? id };
};

const planIn = (raw: unknown): OpenPlan | undefined => {
  const plan = parsePlan(raw);
  return plan === undefined ? undefined : { id: plan.id, name: plan.title, groupId: plan.groupId };
};

const notebookIn = (raw: unknown): OpenItem | undefined => {
  const notebook = parseNotebook(raw, undefined);
  return notebook === undefined ? undefined : { id: notebook.id, name: notebook.name };
};

// The library has no command for the drive of one group alone, only a sweep over every group, team and site. Its command
// for the next page reads each address of Graph, and this one is what the sweep asks for each group.
const driveOf = (groupId: string): Record<string, string> => ({ url: `https://graph.microsoft.com/v1.0/groups/${encodeURIComponent(groupId)}/drive` });

const isTruncated = (raw: unknown): boolean => (raw as { readonly truncated?: unknown } | null)?.truncated === true;

const PART_OF_THE_SITES: OpenSourcesError = { kind: 'permanent', message: 'the site index did not come to its end' };

export const createOpenSourcesFromCall = (call: MarcelCall): OpenSourcesReader => {
  return {
    teams: async () => everyEntry(call, { name: 'list-joined-teams', params: {} }, (raw) => named(raw, 'displayName')),
    groups: async () =>
      everyEntry(call, { name: 'list-my-memberships', params: {} }, (raw) => {
        const group = groupOf(raw);
        return group === undefined ? undefined : { id: group.id, name: group.name };
      }),
    channels: async (teamId) => everyEntry(call, { name: 'list-team-channels', params: { teamId } }, (raw) => named(raw, 'displayName')),
    plans: async (groupId) =>
      everyEntry(call, groupId === undefined ? { name: 'list-planner-plans', params: {} } : { name: 'list-group-planner-plans', params: { groupId } }, planIn),
    libraries: async (siteId) => everyEntry(call, { name: 'list-sharepoint-site-drives', params: { siteId } }, (raw) => named(raw, 'name')),
    notebooks: async (siteId) =>
      everyEntry(call, siteId === undefined ? { name: 'list-onenote-notebooks', params: {} } : { name: 'list-sharepoint-site-onenote-notebooks', params: { siteId } }, notebookIn),
    sites: async () => {
      const raw = await call('search-all-accessible-sites', { query: '*' });
      if (!raw.ok) return raw;
      return isTruncated(raw.value) ? err(PART_OF_THE_SITES) : ok(listOf(raw.value).flatMap(toSite));
    },
    // The address of a library is under the one of its site. Graph refuses for good a group with no files, and one whose
    // files the person cannot open.
    siteUrlOf: async (groupId) => {
      const drive = await call('next-page', driveOf(groupId));
      if (drive.ok) return ok(siteUrlOfLibrary(readString(drive.value, 'webUrl') ?? ''));
      return drive.error.kind === 'permanent' ? ok(undefined) : drive;
    },
  };
};
