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

// `team` is what the notes of the channel say, absent when it has none.
type Told = { readonly id: string; readonly state: ChannelState; readonly team: string | undefined };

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
  const teamOf = async (folder: string, { posts }: ChannelState): Promise<string | undefined> => {
    for (const { file } of Object.values(posts)) {
      const inFolder = file.split(`/${folder}/`).at(-1) ?? '';
      const note = await peekAt(files, `${kbRoot}/${folder}/${inFolder}`);
      const said = note.ok ? idOfNote('team', note.value) : undefined;
      if (said !== undefined) return said;
    }
    return undefined;
  };
  // Undefined when Microsoft does not say now whether there is such a team. One that it does not know is a word that somebody
  // wrote into a note. One that gives no access is a team all the same.
  const isTeam = async (id: string): Promise<boolean | undefined> => {
    const listed = await teams.listChannels(id);
    if (listed.ok || refusedAccess(listed.error)) return true;
    return canPass(listed.error.kind) ? undefined : false;
  };
  // The first team gives its channels, so each of those is its own, whatever a note says. Any other leaves when the team it names
  // is one, and one without a note goes with it. Undefined when one of the answers is still to come.
  const notListed = async (told: ReadonlyArray<Told>, own: ReadonlySet<string>, first: string): Promise<ReadonlyArray<Channel> | undefined> => {
    const foreign = told.filter(({ id }) => !own.has(id));
    const named = [...new Set(foreign.flatMap(({ team }) => (team === undefined || team === first ? [] : [team])))];
    const answers = await Promise.all(named.map(async (id) => ({ id, team: await isTeam(id) })));
    if (answers.some(({ team }) => team === undefined)) return undefined;
    const real = answers.flatMap(({ id, team }) => (team === true ? [id] : []));
    return foreign.flatMap(({ id, state, team = real[0] }) => (team !== undefined && real.includes(team) ? [{ id, state, team }] : []));
  };
  // Asked only while a note names another team. Undefined when Microsoft does not give the list now. When it never does, as for a
  // team that is deleted, only the notes say whose a channel is, and one without a note stays.
  const othersOf = async (folder: string, { source, channels }: TeamState): Promise<Others | undefined> => {
    const told: ReadonlyArray<Told> = await Promise.all(Object.entries(channels).map(async ([id, state]) => ({ id, state, team: await teamOf(folder, state) })));
    const byNote = told.flatMap(({ id, state, team }) => (team === undefined || team === source.id ? [] : [{ id, state, team }]));
    if (byNote.length === 0) return { channels: [], unsure: [] };
    const listed = await teams.listChannels(source.id);
    if (!listed.ok) return canPass(listed.error.kind) ? undefined : { channels: byNote, unsure: told.filter(({ team }) => team === undefined).map(({ state }) => state.name) };
    const leaving = await notListed(told, new Set(listed.value.map(({ id }) => id)), source.id);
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
