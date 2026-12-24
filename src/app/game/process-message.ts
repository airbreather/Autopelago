import type { PlayersManager } from '@airbreather/archipelago.js';
import type BitArray from '@bitarray/typedarray';
import type { Message } from '../archipelago-client';
import type { DefiningGameState } from './defining-state';
import { parseCommand } from './parse-command';
import type { RegionLocks } from './region-locks';
import {
  addUserRequestedLocation,
  getMessageForAddUserRequestedLocationResult,
  getMessageForRemoveUserRequestedLocationResult,
  removeUserRequestedLocation,
} from './user-location-requests';

interface ProcessMessageOptions {
  state: DefiningGameState;
  regionLocks: RegionLocks;
  locationIsChecked: Readonly<BitArray>;
  msg: Message;
  players: PlayersManager;
}
export function processMessage({ state, regionLocks, locationIsChecked, msg, players }: ProcessMessageOptions) {
  switch (msg.type) {
    case 'playerChat':
      if (msg.player.team !== players.self.team) {
        return state;
      }
      // eslint-disable-next-line no-fallthrough
    case 'serverChat':
      break;

    default:
      return state;
  }

  const command = parseCommand(msg, players);
  if (command === null) {
    return state;
  }

  const { defs: { allLocations, locationNameLookup } } = state;
  switch (command.type) {
    case 'help': {
      return {
        ...state,
        outgoingMessages: state.outgoingMessages.push(
          'Commands you can use are:',
          `1. ${command.actualTag}go LOCATION_NAME`,
          `2. ${command.actualTag}stop LOCATION_NAME`,
          `3. ${command.actualTag}list`,
          'LOCATION_NAME refers to whatever text you got in your hint, like "Basketball" or "Before Prawn Stars #12".',
        ),
      };
    }

    case 'unrecognized': {
      return {
        ...state,
        outgoingMessages: state.outgoingMessages.push(
          `Say "${command.actualTag}help" (without the quotes) for a list of commands.`,
        ),
      };
    }

    case 'go':
    case 'stop': {
      const { locationName } = command;
      const loc = locationNameLookup.get(locationName) ?? NaN;
      let requestingSlotNumber = 0;
      let respondTo = '[Server]';
      if (msg.type === 'playerChat') {
        requestingSlotNumber = msg.player.slot;
        respondTo = msg.player.alias;
      }

      if (Number.isNaN(loc)) {
        return {
          ...state,
          outgoingMessages: state.outgoingMessages.push(
            `Um... excuse me, but... I don't know what a '${locationName}' is...`,
          ),
        };
      }

      if (command.type === 'go') {
        const result = addUserRequestedLocation(state, requestingSlotNumber, loc);
        return {
          ...result.newState,
          outgoingMessages: result.newState.outgoingMessages.push(
            getMessageForAddUserRequestedLocationResult({ state: result.newState, regionLocks, locationIsChecked, loc, requestingSlotNumber, result, probablyPlayerAlias: respondTo, players }),
          ),
        };
      }
      else {
        const result = removeUserRequestedLocation(state, requestingSlotNumber, loc);
        return {
          ...result.newState,
          outgoingMessages: result.newState.outgoingMessages.push(
            getMessageForRemoveUserRequestedLocationResult({ state: result.newState, loc, requestingSlotNumber, result, probablyPlayerAlias: respondTo, players }),
          ),
        };
      }
    }

    case 'list': {
      const { regionIsHardLocked } = regionLocks;
      const userRequestedLocations = state.userRequestedLocations;
      if (userRequestedLocations.size === 0) {
        return {
          ...state,
          outgoingMessages: state.outgoingMessages.push(
            'I don\'t have anything I\'m trying to get to... oh no, was I supposed to?',
          ),
        };
      }

      const userRequestedLocationsSet = new Set(userRequestedLocations.map(l => l.location));
      if (userRequestedLocationsSet.size === 1) {
        return {
          ...state,
          outgoingMessages: state.outgoingMessages.push(
            `I'm focusing on trying to get to just 1 place: ${locationTag([...userRequestedLocationsSet][0])}`,
          ),
        };
      }

      const firstMessage = userRequestedLocationsSet.size > 5
        ? `I have a list of ${userRequestedLocationsSet.size.toString()} places that I'm going to focus on getting to. Here are the first 5:`
        : `Here are the ${userRequestedLocationsSet.size.toString()} places that I'm going to focus on getting to:`;
      return {
        ...state,
        outgoingMessages: state.outgoingMessages.push(
          firstMessage,
          ...[...userRequestedLocationsSet].slice(0, 5).map(l => locationTag(l)),
        ),
      };

      function locationTag(location: number) {
        const loc = allLocations[location];
        return `'${loc.name}' (${regionIsHardLocked[loc.regionLocationKey[0]] ? 'blocked' : 'unblocked'})`;
      }
    }
  }
}
