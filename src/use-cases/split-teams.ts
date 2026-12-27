import { withSource } from '../domain/chosen-sources.ts';
import { idOfNote } from '../domain/folder-owner.ts';
import { CATEGORY_FOLDER } from '../domain/kb-category.ts';
import { err, ok } from '../domain/result.ts';
import type { Result } from '../domain/result.ts';
import { isBusyKind } from '../domain/retry-policy.ts';
import { sourceKey } from '../domain/sync-state.ts';
import { parseTeamState, serializeTeamState } from '../domain/team-state.ts';
import type { ChannelState, TeamState } from '../domain/team-state.ts';
import { parseJson } from '../domain/utilities/parse-json.ts';
import { peekAt } from './peek-at.ts';
import type { ChosenStore } from './chosen-store.ts';
import type { Files } from './ports/files.ts';
import type { StepError } from './ports/step-error.ts';
import type { TeamReader } from './ports/team-reader.ts';
import type { RenewedState } from './renew-states.ts';
import { STATE_FILE_NAME } from './state-file.ts';
import { refusedAccess } from './thread-links.ts';

export type SplitTeamsDeps = {
  readonly files: Pick<Files, 'listDirectoryNames' | 'readText' | 'writeText'>;
  readonly kbRoot: string;
  readonly chosen: ChosenStore;
  readonly teams: Pick<TeamReader, 'listChannels'>;
};

type Split = Result<ReadonlyArray<RenewedState>, StepError>;

type Channel = { readonly id: string; readonly state: ChannelState; readonly team: string };

// `named` are the teams that the notes of the channel name, the one of most notes first, and none for a channel without a note.
type Told = { readonly id: string; readonly state: ChannelState; readonly named: ReadonlyArray<string> };

// `unsure`: channels that nobody could tell the team of, which stay with the first.
type Others = { readonly channels: ReadonlyArray<Channel>; readonly unsure: ReadonlyArray<string> };

const unsureLine = (unsure: ReadonlyArray<string>): string =>
  unsure.length === 0 ? '' : ` Nothing says which team these are of, so they stay with the first one: ${unsure.join(', ')}.`;

const lineOf = (folder: string, { channels, unsure }: Others): string =>
  `${folder} held the channels of two teams with one name. These are of the other team and are read again into a folder of its own: ` +
  `${channels.map(({ state }) => state.name).join(', ')}. The notes that they have in ${folder} stay there, and nothing new comes to them.${unsureLine(unsure)}`;

const canPass = (kind: string): boolean => isBusyKind(kind) || kind === 'auth';

const laterLine = (folder: string): string =>
  `${folder} holds the channels of two teams with one name. Microsoft did not give the list of the channels, so the two are separated in a later run.`;

const without = (state: TeamState, channels: ReadonlyArray<Channel>): TeamState => {
  const gone = new Set(channels.map(({ id }) => id));
  return { ...state, channels: Object.fromEntries(Object.entries(state.channels).filter(([id]) => !gone.has(id))) };
};

// Version 0.3.0 wrote two teams of one name into one folder, with one record under the id of the first. The notes say
// which channels are of the other team: those leave the record, and the other team is chosen with them, so it is read
// whole. Run before any source reads. The choice is on the disk first, so a run that is killed between the two does it again.
export const createSplitTeams = ({ files, kbRoot, chosen, teams }: SplitTeamsDeps): (() => Promise<Split>) => {
  // The record keeps the path of a note from the folder that the copy was in then.
  const idIn = async (folder: string, file: string): Promise<string | undefined> => {
    const inFolder = file.split(`/${folder}/`).at(-1) ?? '';
    const note = await peekAt(files, `${kbRoot}/${folder}/${inFolder}`);
    return note.ok ? idOfNote('team', note.value) : undefined;
  };
  // The posts of one channel are never of two teams, and a person can change the id in a note. So a note that names the first
  // team is enough for the first, and only a channel that another team is named in has all its notes read.
  const namedIn = async (folder: string, { posts }: ChannelState, first: string): Promise<ReadonlyArray<string>> => {
    const count = new Map<string, number>();
    for (const { file } of Object.values(posts)) {
      const said = await idIn(folder, file);
      if (said === first) return [first];
      if (said !== undefined) count.set(said, (count.get(said) ?? 0) + 1);
    }
    return [...count].toSorted(([, left], [, right]) => right - left).map(([id]) => id);
  };
  // Undefined when Microsoft does not say now whether there is such a team. One that it does not know is a word that somebody
  // wrote into a note. One that gives no access is a team all the same.
  const isTeam = async (id: string): Promise<boolean | undefined> => {
    const listed = await teams.listChannels(id);
    if (listed.ok || refusedAccess(listed.error)) return true;
    return canPass(listed.error.kind) ? undefined : false;
  };
  // Those of `ids` that are teams. Undefined when one of the answers is still to come.
  const teamsAmong = async (ids: ReadonlyArray<string>): Promise<ReadonlyArray<string> | undefined> => {
    const answers = await Promise.all([...new Set(ids)].map(async (id) => ({ id, team: await isTeam(id) })));
    return answers.some(({ team }) => team === undefined) ? undefined : answers.flatMap(({ id, team }) => (team === true ? [id] : []));
  };
  // The first team gives its channels, so each of those is its own, whatever a note says. Any other leaves when a team that it
  // names is one, and one without a note goes with it. Undefined when one of the answers is still to come.
  const notListed = async (foreign: ReadonlyArray<Told>): Promise<ReadonlyArray<Channel> | undefined> => {
    const real = await teamsAmong(foreign.flatMap(({ named }) => named));
    if (real === undefined) return undefined;
    const teamOf = (named: ReadonlyArray<string>): string | undefined => (named.length === 0 ? real[0] : named.find((id) => real.includes(id)));
    return foreign.flatMap(({ id, state, named }) => {
      const team = teamOf(named);
      return team === undefined ? [] : [{ id, state, team }];
    });
  };
  // The first team is gone, so only the notes say whose a channel is, and one without a note stays. When they name more than one
  // team, the one that Microsoft knows is taken.
  const byNotes = async (told: ReadonlyArray<Told>): Promise<Others | undefined> => {
    const real = await teamsAmong(told.flatMap(({ named }) => (named.length > 1 ? named : [])));
    if (real === undefined) return undefined;
    const whose = told.map(({ id, state, named }) => ({ id, state, team: named.length > 1 ? named.find((one) => real.includes(one)) : named[0] }));
    return {
      channels: whose.flatMap(({ id, state, team }) => (team === undefined ? [] : [{ id, state, team }])),
      unsure: whose.filter(({ team }) => team === undefined).map(({ state }) => state.name),
    };
  };
  // Asked only while the notes of a channel name another team and never the first. Undefined when Microsoft does not give the
  // list now. When it never does, as for a team that is deleted, the notes say it.
  const othersOf = async (folder: string, { source, channels }: TeamState): Promise<Others | undefined> => {
    const all: ReadonlyArray<Told> = await Promise.all(Object.entries(channels).map(async ([id, state]) => ({ id, state, named: await namedIn(folder, state, source.id) })));
    const told = all.filter(({ named }) => named[0] !== source.id);
    if (told.every(({ named }) => named.length === 0)) return { channels: [], unsure: [] };
    const listed = await teams.listChannels(source.id);
    if (!listed.ok) return canPass(listed.error.kind) ? undefined : byNotes(told);
    const own = new Set(listed.value.map(({ id }) => id));
    const leaving = await notListed(told.filter(({ id }) => !own.has(id)));
    return leaving === undefined ? undefined : { channels: leaving, unsure: [] };
  };
  const choose = async (name: string, channels: ReadonlyArray<Channel>): Promise<Result<void, StepError>> => {
    const held = await chosen.load();
    if (!held.ok) return held;
    const added = channels.reduce((carried, { id, state, team }) => withSource(carried, { kind: 'team', id: team, name, parts: [{ id, name: state.name }] }), held.value);
    return chosen.save(added);
  };
  const split = async (folder: string): Promise<Split> => {
    const path = `${kbRoot}/${folder}/${STATE_FILE_NAME}`;
    const text = await files.readText(path);
    const raw = text.ok ? parseJson(text.value) : text;
    const state = raw.ok ? parseTeamState(raw.value) : raw;
    // The sync of the team says what is wrong with its record.
    if (!state.ok) return ok([]);
    const { source } = state.value;
    const others = await othersOf(folder, state.value);
    if (others === undefined) return ok([{ id: sourceKey(source), source, line: laterLine(folder) }]);
    if (others.channels.length === 0) return ok([]);
    const kept = await choose(source.name, others.channels);
    if (!kept.ok) return kept;
    const written = await files.writeText(path, serializeTeamState(without(state.value, others.channels)));
    if (!written.ok) return err({ step: 'splitTeam', cause: written.error.kind, message: `${path} will not write: ${written.error.message}` });
    return ok([{ id: sourceKey(source), source, line: lineOf(folder, others) }]);
  };
  return async () => {
    const names = await files.listDirectoryNames(`${kbRoot}/${CATEGORY_FOLDER.team}`);
    const done: RenewedState[] = [];
    for (const name of names.ok ? names.value : []) {
      const one = await split(`${CATEGORY_FOLDER.team}/${name}`);
      if (!one.ok) return one;
      done.push(...one.value);
    }
    return ok(done);
  };
};
