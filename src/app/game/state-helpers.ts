import BitArray from '@bitarray/typedarray';
import { List } from 'immutable';
import type { AutopelagoUniqueItemKey } from '../data/items';
import type { AutopelagoStoredData } from '../data/slot-data';
import { createWeightedSampler } from '../utils/weighted-sampler';
import type { DefiningGameState } from './defining-state';
import { determineDesirability, determineTargetLocation, type TargetLocationResult } from './location-routing';
import type { RegionLocks } from './region-locks';
import { type TargetLocationEvidence, targetLocationEvidenceToJSONSerializable } from './target-location-evidence';

interface RatCountOptions {
  state: Pick<DefiningGameState, 'ratCountByItemNetworkId' | 'receivedItemNetworkIds'>;
}
export function ratCount({ state }: RatCountOptions) {
  const lkp = state.ratCountByItemNetworkId;
  let ratCount = 0;
  for (const item of state.receivedItemNetworkIds) {
    const count = lkp.get(item);
    if (typeof count === 'number') {
      ratCount += count;
    }
  }
  return ratCount;
}

interface VictoryLocationOptions {
  state: Pick<DefiningGameState, 'defs' | 'victoryLocationYamlKey'>;
}
export function victoryLocation({ state }: VictoryLocationOptions) {
  const { defs: { victoryLocationsByYamlKey }, victoryLocationYamlKey } = state;
  const victoryLocation = victoryLocationsByYamlKey.get(victoryLocationYamlKey);
  if (victoryLocation === undefined) {
    throw new Error(`unknown victory location: ${victoryLocationYamlKey}. this is a programming error!`);
  }
  return victoryLocation;
}

interface LocationIsCheckedOptions {
  state: Pick<DefiningGameState, 'checkedLocations' | 'defs'>;
}
export function locationIsChecked({ state }: LocationIsCheckedOptions) {
  const { checkedLocations, defs: { allLocations } } = state;
  const locationIsChecked = new BitArray(allLocations.length);
  for (const loc of checkedLocations) {
    locationIsChecked[loc] = 1;
  }
  return locationIsChecked;
}

interface HasCompletedGoalOptions {
  state: Pick<DefiningGameState, 'checkedLocations'>;
  victoryLocation: number;
}
export function hasCompletedGoal({ state, victoryLocation }: HasCompletedGoalOptions) {
  for (const loc of state.checkedLocations) {
    if (loc === victoryLocation) {
      return true;
    }
  }
  return false;
}

interface AllLocationsAreCheckedOptions {
  state: Pick<DefiningGameState, 'checkedLocations' | 'defs'>;
  hasCompletedGoal: boolean;
}
export function allLocationsAreChecked({ state, hasCompletedGoal }: AllLocationsAreCheckedOptions) {
  return hasCompletedGoal && state.checkedLocations.size === state.defs.allLocations.length;
}

interface ReceivedUniqueItemsOptions {
  state: Pick<DefiningGameState, 'receivedItemNetworkIds' | 'uniqueItemsByNetworkId'>;
}
export function receivedUniqueItems({ state }: ReceivedUniqueItemsOptions): ReadonlySet<AutopelagoUniqueItemKey> {
  const s = new Set<AutopelagoUniqueItemKey>();
  const lkp = state.uniqueItemsByNetworkId;
  for (const rec of state.receivedItemNetworkIds) {
    const item = lkp.get(rec);
    if (item) {
      s.add(item);
    }
  }
  return s;
}

interface LocationIsUnclearedClearableLandmarkOptions {
  state: Pick<DefiningGameState, 'defs'>;
  regionLocks: Pick<RegionLocks, 'regionIsLandmarkWithRequirementSatisfied'>;
  locationIsChecked: Readonly<BitArray>;
}
export function locationIsUnclearedClearableLandmark({ state, regionLocks, locationIsChecked }: LocationIsUnclearedClearableLandmarkOptions) {
  const { defs: { allLocations, allRegions } } = state;
  const { regionIsLandmarkWithRequirementSatisfied } = regionLocks;
  const _locationIsChecked = locationIsChecked;
  const result = new BitArray(allLocations.length);
  for (const region of allRegions) {
    if ('loc' in region && regionIsLandmarkWithRequirementSatisfied[region.key] && !_locationIsChecked[region.loc]) {
      result[region.loc] = 1;
    }
  }
  return result;
}

interface ClearedOrClearableLandmarksOptions {
  regionLocks: Pick<RegionLocks, 'regionIsHardLocked' | 'regionIsLandmarkWithRequirementSatisfied'>;
}
export function clearedOrClearableLandmarks({ regionLocks }: ClearedOrClearableLandmarksOptions) {
  const { regionIsHardLocked, regionIsLandmarkWithRequirementSatisfied } = regionLocks;
  const result: number[] = [];
  for (let i = 0; i < regionIsLandmarkWithRequirementSatisfied.length; i++) {
    if (regionIsLandmarkWithRequirementSatisfied[i] && !regionIsHardLocked[i]) {
      result.push(i);
    }
  }
  return List(result);
}

interface TargetLocationEvidenceOptions {
  state: Pick<DefiningGameState, 'auraDrivenLocations' | 'defs' | 'hyperFocusLocation' | 'startledCounter' | 'userRequestedLocations'>;
  regionLocks: Pick<RegionLocks, 'regionIsHardLocked'>;
  clearedOrClearableLandmarks: List<number>;
}
export function targetLocationEvidence({ state, regionLocks, clearedOrClearableLandmarks }: TargetLocationEvidenceOptions): TargetLocationEvidence {
  if (state.startledCounter > 0) {
    return { isStartled: true } satisfies TargetLocationEvidence;
  }

  const hyperFocusLocation = state.hyperFocusLocation;
  if (hyperFocusLocation !== null) {
    if (regionLocks.regionIsHardLocked[state.defs.allLocations[hyperFocusLocation].regionLocationKey[0]]) {
      return {
        isStartled: false,
        reachableHyperFocusLocation: hyperFocusLocation,
      } satisfies TargetLocationEvidence;
    }
  }

  const firstAuraDrivenLocation = state.auraDrivenLocations.first() ?? null;
  if (firstAuraDrivenLocation !== null) {
    return { isStartled: false, firstAuraDrivenLocation } satisfies TargetLocationEvidence;
  }
  const userRequestedLocations = state.userRequestedLocations;
  return userRequestedLocations.size === 0
    ? { isStartled: false, firstAuraDrivenLocation, clearedOrClearableLandmarks, userRequestedLocations: null }
    : { isStartled: false, firstAuraDrivenLocation, clearedOrClearableLandmarks, userRequestedLocations };
}

interface NextLocationTowardsTargetOptions {
  state: Pick<DefiningGameState, 'currentLocation'>;
  targetLocationDetail: Pick<TargetLocationResult, 'path'>;
}
export function nextLocationTowardsTarget({ state, targetLocationDetail }: NextLocationTowardsTargetOptions) {
  const route = targetLocationDetail.path;
  return route[Math.min(route.indexOf(state.currentLocation) + 1, route.length - 1)];
}

interface TargetLocationChosenBecauseSmartOptions {
  state: Pick<DefiningGameState, 'locationIsProgression'>;
  targetLocationResult: Pick<TargetLocationResult, 'location' | 'reason'>;
}
export function targetLocationChosenBecauseSmart({ state, targetLocationResult }: TargetLocationChosenBecauseSmartOptions) {
  return Boolean(
    targetLocationResult.reason === 'aura-driven'
    && state.locationIsProgression[targetLocationResult.location],
  );
}

interface TargetLocationChosenBecauseConspiratorialOptions {
  state: Pick<DefiningGameState, 'locationIsTrap'>;
  targetLocationResult: Pick<TargetLocationResult, 'location' | 'reason'>;
}
export function targetLocationChosenBecauseConspiratorial({ state, targetLocationResult }: TargetLocationChosenBecauseConspiratorialOptions) {
  return Boolean(
    targetLocationResult.reason === 'aura-driven'
    && state.locationIsTrap[targetLocationResult.location],
  );
}

interface CanEventuallyAdvanceOptions {
  state: Pick<DefiningGameState, 'currentLocation'>;
  allLocationsAreChecked: boolean;
  targetLocationResult: Pick<TargetLocationResult, 'location' | 'reason'>;
}
export function canEventuallyAdvance({ state, allLocationsAreChecked, targetLocationResult }: CanEventuallyAdvanceOptions) {
  return !(
    allLocationsAreChecked
    && targetLocationResult.reason === 'game-over'
    && state.currentLocation === targetLocationResult.location
  );
}

interface AsStoredDataOptions {
  state: Pick<DefiningGameState, 'foodFactor' | 'luckFactor' | 'energyFactor' | 'styleFactor' | 'distractionCounter' | 'startledCounter' | 'hasConfidence' | 'mercyFactor' | 'sluggishCarryover' | 'processedReceivedItemCount' | 'currentLocation' | 'hyperFocusLocation' | 'auraDrivenLocations' | 'userRequestedLocations' | 'previousTargetLocationEvidence' | 'impendingDoom'>;
}
export function asStoredData({ state }: AsStoredDataOptions): AutopelagoStoredData {
  return {
    foodFactor: state.foodFactor,
    luckFactor: state.luckFactor,
    energyFactor: state.energyFactor,
    styleFactor: state.styleFactor,
    distractionCounter: state.distractionCounter,
    startledCounter: state.startledCounter,
    hasConfidence: state.hasConfidence,
    mercyFactor: state.mercyFactor,
    sluggishCarryover: state.sluggishCarryover,
    processedReceivedItemCount: state.processedReceivedItemCount,
    currentLocation: state.currentLocation,
    hyperFocusLocation: state.hyperFocusLocation,
    auraDrivenLocations: state.auraDrivenLocations.toJS(),
    userRequestedLocations: state.userRequestedLocations.toJS().map(l => ({
      location: l.location,
      userSlot: l.userSlot,
    })),
    previousTargetLocationEvidence: targetLocationEvidenceToJSONSerializable(state.previousTargetLocationEvidence),
    impendingDoom: state.impendingDoom,
  };
}

interface SampleMessageOptions {
  state: Pick<DefiningGameState, 'messagesForChangedTarget' | 'messagesForEnterGoMode' | 'messagesForEnterBK' | 'messagesForRemindBK' | 'messagesForExitBK' | 'messagesForCompletedGoal' | 'messagesForImpendingDoom'>;
}
export function sampleMessage({ state }: SampleMessageOptions) {
  return {
    forChangedTarget: createWeightedSampler(state.messagesForChangedTarget),
    forEnterGoMode: createWeightedSampler(state.messagesForEnterGoMode),
    forEnterBK: createWeightedSampler(state.messagesForEnterBK),
    forRemindBK: createWeightedSampler(state.messagesForRemindBK),
    forExitBK: createWeightedSampler(state.messagesForExitBK),
    forCompletedGoal: createWeightedSampler(state.messagesForCompletedGoal),
    forImpendingDoom: createWeightedSampler(state.messagesForImpendingDoom),
  };
}

interface UncheckedAuraDrivenLocationsOptions {
  state: Pick<DefiningGameState, 'auraDrivenLocations' | 'checkedLocations'>;
}
export function uncheckedAuraDrivenLocations({ state }: UncheckedAuraDrivenLocationsOptions) {
  const { auraDrivenLocations, checkedLocations } = state;
  return auraDrivenLocations.filter(l => !checkedLocations.has(l));
}

interface DesirabilityOptions {
  state: Pick<DefiningGameState, 'auraDrivenLocations' | 'defs' | 'hyperFocusLocation' | 'startledCounter' | 'userRequestedLocations'>;
  receivedUniqueItems: ReadonlySet<AutopelagoUniqueItemKey>;
  ratCount: number;
  victoryLocation: number;
  locationIsChecked: Readonly<BitArray>;
}
export function desirability({ state, receivedUniqueItems, ratCount, victoryLocation, locationIsChecked }: DesirabilityOptions) {
  return determineDesirability({
    defs: state.defs,
    receivedUniqueItems,
    ratCount,
    victoryLocation,
    locationIsChecked,
    isStartled: state.startledCounter > 0,
    hyperFocusLocation: state.hyperFocusLocation,
    userRequestedLocations: state.userRequestedLocations,
    auraDrivenLocations: state.auraDrivenLocations,
  });
}

interface TargetLocationResultOptions {
  state: Pick<DefiningGameState, 'currentLocation' | 'defs'>;
  desirability: readonly number[];
  locationIsUnclearedClearableLandmark: Readonly<BitArray>;
}
export function targetLocationResult({ state, desirability, locationIsUnclearedClearableLandmark }: TargetLocationResultOptions) {
  return determineTargetLocation({
    defs: state.defs,
    desirability,
    locationIsUnclearedClearableLandmark,
    currentLocation: state.currentLocation,
  });
}
