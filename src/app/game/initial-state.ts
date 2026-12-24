import BitArray from '@bitarray/typedarray';
import { List, Set as ImmutableSet } from 'immutable';
import { xoroshiro128plus } from 'pure-rand/generator/xoroshiro128plus';
import { BAKED_DEFINITIONS_BY_VICTORY_LANDMARK } from '../data/resolved-definitions';
import type { UserRequestedLocation } from '../data/slot-data';
import type { AnimatableAction, DefiningGameState } from './defining-state';

export function createInitialState(overrides?: Partial<DefiningGameState>): DefiningGameState {
  return {
    defs: BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet,
    lactoseIntolerant: false,
    victoryLocationYamlKey: 'snakes_on_a_planet',
    uniqueItemsByNetworkId: new Map(),
    aurasGrantedByItemNetworkId: new Map(),
    ratCountByItemNetworkId: new Map(),
    locationIsProgression: new BitArray(0),
    locationIsTrap: new BitArray(0),
    messagesForChangedTarget: [],
    messagesForEnterGoMode: [],
    messagesForEnterBK: [],
    messagesForRemindBK: [],
    messagesForExitBK: [],
    messagesForCompletedGoal: [],
    messagesForImpendingDoom: [],
    sendDeathLink: false,
    deathDelaySeconds: NaN,
    foodFactor: NaN,
    luckFactor: NaN,
    energyFactor: NaN,
    styleFactor: NaN,
    distractionCounter: NaN,
    startledCounter: NaN,
    hasConfidence: false,
    mercyFactor: NaN,
    sluggishCarryover: false,
    processedReceivedItemCount: NaN,
    currentLocation: -1,
    hyperFocusLocation: null,
    auraDrivenLocations: List<number>(),
    userRequestedLocations: List<Readonly<UserRequestedLocation>>(),
    previousTargetLocationEvidence: {
      isStartled: false,
      userRequestedLocations: null,
      firstAuraDrivenLocation: null,
      clearedOrClearableLandmarks: List<number>(),
    },
    receivedItemNetworkIds: List<number>(),
    checkedLocations: ImmutableSet<number>(),
    prng: xoroshiro128plus(42),
    outgoingCheckedLocations: List<number>(),
    outgoingAnimatableActions: List<AnimatableAction>(),
    outgoingMessages: List<string>(),
    outgoingAuraDrivenLocations: List<number>(),
    impendingDoom: false,
    outgoingDeathCause: null,
    ...overrides,
  };
}
