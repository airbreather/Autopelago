import type { PlayersManager } from '@airbreather/archipelago.js';
import type { Message } from '../archipelago-client';
import { enrich } from './enriched-state';
import { parseCommand } from './parse-command';
import {
  addUserRequestedLocation,
  getMessageForAddUserRequestedLocationResult,
  getMessageForRemoveUserRequestedLocationResult,
  removeUserRequestedLocation,
} from './user-location-requests';

export function processMessage(store: ReturnType<typeof enrich>, msg: Message, players: PlayersManager) {
  switch (msg.type) {
    case 'playerChat':
      if (msg.player.team !== players.self.team) {
        return store.definingState;
      }
      // eslint-disable-next-line no-fallthrough
    case 'serverChat':
      break;

    default:
      return store.definingState;
  }

  const command = parseCommand(msg, players);
  if (command === null) {
    return store.definingState;
  }

  const defs = store.defs();
  switch (command.type) {
    case 'help': {
      return {
        ...store.definingState,
        outgoingMessages: store.outgoingMessages.push(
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
        ...store.definingState,
        outgoingMessages: store.outgoingMessages.push(
          `Say "${command.actualTag}help" (without the quotes) for a list of commands.`,
        ),
      };
    }

    case 'go':
    case 'stop': {
      const { locationName } = command;
      const loc = defs.locationNameLookup.get(locationName) ?? NaN;
      let requestingSlotNumber = 0;
      let respondTo = '[Server]';
      if (msg.type === 'playerChat') {
        requestingSlotNumber = msg.player.slot;
        respondTo = msg.player.alias;
      }

      if (Number.isNaN(loc)) {
        return {
          ...store.definingState,
          outgoingMessages: store.outgoingMessages.push(
            `Um... excuse me, but... I don't know what a '${locationName}' is...`,
          ),
        };
      }

      if (command.type === 'go') {
        const result = addUserRequestedLocation(store, requestingSlotNumber, loc);
        const newEnrichedState = enrich(result.newState);
        return {
          ...newEnrichedState.definingState,
          outgoingMessages: newEnrichedState.outgoingMessages.push(
            getMessageForAddUserRequestedLocationResult(newEnrichedState, loc, requestingSlotNumber, result, respondTo, players),
          ),
        };
      }
      else {
        const result = removeUserRequestedLocation(store, requestingSlotNumber, loc);
        const newEnrichedState = enrich(result.newState);
        return {
          ...newEnrichedState.definingState,
          outgoingMessages: newEnrichedState.outgoingMessages.push(
            getMessageForRemoveUserRequestedLocationResult(newEnrichedState, loc, requestingSlotNumber, result, respondTo, players),
          ),
        };
      }
    }

    case 'list': {
      const { regionIsHardLocked } = store.regionLocks();
      const userRequestedLocations = store.userRequestedLocations;
      if (userRequestedLocations.size === 0) {
        return {
          ...store.definingState,
          outgoingMessages: store.outgoingMessages.push(
            'I don\'t have anything I\'m trying to get to... oh no, was I supposed to?',
          ),
        };
      }

      const userRequestedLocationsSet = new Set(userRequestedLocations.map(l => l.location));
      if (userRequestedLocationsSet.size === 1) {
        return {
          ...store.definingState,
          outgoingMessages: store.outgoingMessages.push(
            `I'm focusing on trying to get to just 1 place: ${locationTag([...userRequestedLocationsSet][0])}`,
          ),
        };
      }

      const firstMessage = userRequestedLocationsSet.size > 5
        ? `I have a list of ${userRequestedLocationsSet.size.toString()} places that I'm going to focus on getting to. Here are the first 5:`
        : `Here are the ${userRequestedLocationsSet.size.toString()} places that I'm going to focus on getting to:`;
      return {
        ...store.definingState,
        outgoingMessages: store.outgoingMessages.push(
          firstMessage,
          ...[...userRequestedLocationsSet].slice(0, 5).map(l => locationTag(l)),
        ),
      };

      function locationTag(location: number) {
        const { allLocations } = defs;
        const loc = allLocations[location];
        return `'${loc.name}' (${regionIsHardLocked[loc.regionLocationKey[0]] ? 'blocked' : 'unblocked'})`;
      }
    }
  }
}
