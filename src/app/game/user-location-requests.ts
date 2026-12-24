import type { PlayersManager } from '@airbreather/archipelago.js';
import type BitArray from '@bitarray/typedarray';
import type { DefiningGameState } from './defining-state';
import type { RegionLocks } from './region-locks';

interface AlreadyAuraDriven {
  kind: 'already-aura-driven';
  newState: DefiningGameState;
}
interface AlreadyRequested {
  kind: 'already-requested';
  userSlots: readonly number[];
  newState: DefiningGameState;
}
interface NewlyAdded {
  kind: 'newly-added';
  newState: DefiningGameState;
}
type AddUserRequestedLocationResult = AlreadyAuraDriven | AlreadyRequested | NewlyAdded;
export function addUserRequestedLocation(store: DefiningGameState, userSlot: number, location: number): AddUserRequestedLocationResult {
  if (store.auraDrivenLocations.includes(location)) {
    return { kind: 'already-aura-driven', newState: store };
  }

  const alreadyRequested = store.userRequestedLocations.filter(l => l.location === location);
  if (alreadyRequested.size > 0 && alreadyRequested.some(l => l.userSlot === userSlot)) {
    return { kind: 'already-requested', userSlots: [...alreadyRequested.map(l => l.userSlot)], newState: store };
  }

  const newState = {
    ...store,
    userRequestedLocations: store.userRequestedLocations.push({ location, userSlot }),
  };

  return alreadyRequested.size > 0
    ? { kind: 'already-requested', userSlots: [...alreadyRequested.map(l => l.userSlot)], newState }
    : { kind: 'newly-added', newState };
}

interface GetAddMessageOptions {
  state: DefiningGameState;
  regionLocks: RegionLocks;
  locationIsChecked: Readonly<BitArray>;
  loc: number;
  requestingSlotNumber: number;
  result: AddUserRequestedLocationResult;
  probablyPlayerAlias: string;
  players: PlayersManager;
}
export function getMessageForAddUserRequestedLocationResult({ state, regionLocks, locationIsChecked, loc, requestingSlotNumber, result, probablyPlayerAlias, players }: GetAddMessageOptions) {
  const { defs: { allLocations } } = state;
  // get the true name of it
  const exactLocName = allLocations[loc].name;
  if (result.kind === 'already-aura-driven') {
    return state.locationIsProgression[loc]
      ? `Don't worry, ${probablyPlayerAlias}, a little bird already told me ALL about ${exactLocName}.`
      : `Don't worry, ${probablyPlayerAlias}, I'm already on my way to ${exactLocName} after getting an anonymous tip about it.`;
  }

  if (result.kind === 'already-requested') {
    if (result.userSlots.includes(requestingSlotNumber)) {
      return `Hey, ${probablyPlayerAlias}, no worries, I remember ${exactLocName} from when you asked me before.`;
    }

    const firstRequestingUser = result.userSlots[0] === 0
      ? '[Server]'
      : players.teams[players.self.team][result.userSlots[0]].alias;
    return `OK, I'll prioritize ${exactLocName} for you, ${probablyPlayerAlias}. Just so you know, ${firstRequestingUser} already asked me to go there first, but I'll remember that you want me to go there too, in case they change their mind.`;
  }

  if (regionLocks.regionIsHardLocked[allLocations[loc].regionLocationKey[0]]) {
    return `I'll keep it in mind that ${exactLocName} is important to you, ${probablyPlayerAlias}. I can't get there just yet, though, so please be patient with me...`;
  }

  if (locationIsChecked[loc]) {
    return `OK, ${probablyPlayerAlias}, I'll go back to ${exactLocName}. I've already sent out its item before, but I trust you!`;
  }

  return `OK, I'll prioritize ${exactLocName} for you, ${probablyPlayerAlias}!`;
}

interface NotRequested {
  kind: 'not-requested';
  newState: DefiningGameState;
}
interface OnlyRequestedForOthers {
  kind: 'only-requested-for-others';
  otherUserSlots: readonly number[];
  newState: DefiningGameState;
}
interface RemovedPartial {
  kind: 'removed-partial';
  otherUserSlots: readonly number[];
  newState: DefiningGameState;
}
interface RemovedOnly {
  kind: 'removed-only';
  newState: DefiningGameState;
}
type RemoveUserRequestedLocationResult = NotRequested | OnlyRequestedForOthers | RemovedPartial | RemovedOnly;
export function removeUserRequestedLocation(store: DefiningGameState, userSlot: number, location: number): RemoveUserRequestedLocationResult {
  const alreadyRequested = store.userRequestedLocations.filter(l => l.location === location);
  if (alreadyRequested.size === 0) {
    return { kind: 'not-requested', newState: store };
  }

  const toDelete = new Set(userSlot === 0
    ? alreadyRequested
    : alreadyRequested.filter(l => l.userSlot === userSlot));
  if (toDelete.size === 0) {
    return { kind: 'only-requested-for-others', otherUserSlots: [...alreadyRequested.map(l => l.userSlot)], newState: store };
  }

  const newState = {
    ...store,
    userRequestedLocations: store.userRequestedLocations.filter(l => !toDelete.has(l)),
  };
  return toDelete.size === alreadyRequested.size
    ? { kind: 'removed-only', newState }
    : { kind: 'removed-partial', otherUserSlots: [...alreadyRequested.filter(l => !toDelete.has(l)).map(l => l.userSlot)], newState };
}

interface GetRemoveMessageOptions {
  state: DefiningGameState;
  loc: number;
  requestingSlotNumber: number;
  result: RemoveUserRequestedLocationResult;
  probablyPlayerAlias: string;
  players: PlayersManager;
}
export function getMessageForRemoveUserRequestedLocationResult({ state, loc, requestingSlotNumber, result, probablyPlayerAlias, players }: GetRemoveMessageOptions) {
  const { defs: { allLocations } } = state;
  // get the true name of it
  const exactLocName = allLocations[loc].name;
  if (result.kind === 'not-requested') {
    return `OK, ${probablyPlayerAlias}, I won't prioritize ${exactLocName}, but... I already wasn't, so your command didn't do anything.`;
  }

  if (result.kind === 'removed-only') {
    return `OK, ${probablyPlayerAlias}, I won't prioritize ${exactLocName}${requestingSlotNumber === 0 ? '' : ' for you'} anymore.`;
  }

  if (result.kind === 'removed-partial') {
    const playersToReport = result.otherUserSlots.length === 1
      ? result.otherUserSlots[0] === 0
        ? '[Server]'
        : players.teams[players.self.team][result.otherUserSlots[0]].alias
      : result.otherUserSlots.includes(0)
        ? result.otherUserSlots.length === 2
          ? '[Server] and 1 other player'
          : `[Server] and ${(result.otherUserSlots.length - 1).toString()} other players`
        : result.otherUserSlots.length === 1
          ? players.teams[players.self.team][result.otherUserSlots[0]].alias
          : `${result.otherUserSlots.length.toString()} other players`;
    return `OK, ${probablyPlayerAlias}, I won't prioritize ${exactLocName} for you anymore. Just so you know, ${playersToReport} also wanted me to go there, so it's still on my list.`;
  }

  const playersToReport = result.otherUserSlots.length === 1
    ? result.otherUserSlots[0] === 0
      ? '[Server]'
      : players.teams[players.self.team][result.otherUserSlots[0]].alias
    : `${result.otherUserSlots.length.toString()} other players`;
  return `Hey, ${probablyPlayerAlias}, I can't de-prioritize ${exactLocName} for you, because it wasn't requested by you, only by ${playersToReport}.`;
}
