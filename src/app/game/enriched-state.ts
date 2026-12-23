import { computed } from '@angular/core';
import BitArray from '@bitarray/typedarray';
import { List } from 'immutable';
import Queue from 'yocto-queue';
import type { AutopelagoUniqueItemKey } from '../data/items';
import { BAKED_DEFINITIONS_BY_VICTORY_LANDMARK } from '../data/resolved-definitions';
import type { AutopelagoStoredData, UserRequestedLocation } from '../data/slot-data';
import { arraysEqual, bitArraysEqual } from '../utils/equal-helpers';
import { createWeightedSampler } from '../utils/weighted-sampler';
import type { DefiningGameState } from './defining-state';
import {
  buildRequirementIsSatisfied,
  determineDesirability,
  determineTargetLocation,
  type TargetLocationResult,
  targetLocationResultsEqual,
} from './location-routing';
import {
  type TargetLocationEvidence,
  targetLocationEvidenceEquals, targetLocationEvidenceFromJSONSerializable,
  targetLocationEvidenceToJSONSerializable,
} from './target-location-evidence';

interface RegionLocks {
  readonly regionIsHardLocked: Readonly<BitArray>;
  readonly regionIsLandmarkWithRequirementSatisfied: Readonly<BitArray>;
  readonly regionIsLandmarkWithRequirementUnsatisfied: Readonly<BitArray>;
}

function regionLocksEqual(a: RegionLocks, b: RegionLocks) {
  if (a === b) {
    return true;
  }

  return bitArraysEqual(a.regionIsHardLocked, b.regionIsHardLocked)
    && bitArraysEqual(a.regionIsLandmarkWithRequirementSatisfied, b.regionIsLandmarkWithRequirementSatisfied)
    && bitArraysEqual(a.regionIsLandmarkWithRequirementUnsatisfied, b.regionIsLandmarkWithRequirementUnsatisfied);
}

function userRequestedLocationArraysEqual(a: readonly UserRequestedLocation[], b: readonly UserRequestedLocation[]) {
  if (a === b) {
    return true;
  }

  if (a.length !== b.length) {
    return false;
  }
  for (let i = 0; i < a.length; i++) {
    if (a[i].location !== b[i].location || a[i].userSlot !== b[i].userSlot) {
      return false;
    }
  }
  return true;
}

export function storedDataEquals(a: AutopelagoStoredData, b: AutopelagoStoredData) {
  if (a === b) {
    return true;
  }

  return a.foodFactor === b.foodFactor
    && a.luckFactor === b.luckFactor
    && a.energyFactor === b.energyFactor
    && a.styleFactor === b.styleFactor
    && a.distractionCounter === b.distractionCounter
    && a.startledCounter === b.startledCounter
    && a.hasConfidence === b.hasConfidence
    && a.mercyFactor === b.mercyFactor
    && a.sluggishCarryover === b.sluggishCarryover
    && a.processedReceivedItemCount === b.processedReceivedItemCount
    && a.currentLocation === b.currentLocation
    && targetLocationEvidenceEquals(
      targetLocationEvidenceFromJSONSerializable(a.previousTargetLocationEvidence),
      targetLocationEvidenceFromJSONSerializable(b.previousTargetLocationEvidence),
    )
    && arraysEqual(a.auraDrivenLocations, b.auraDrivenLocations)
    && userRequestedLocationArraysEqual(a.userRequestedLocations, b.userRequestedLocations)
    && a.hyperFocusLocation === b.hyperFocusLocation
    && a.impendingDoom === b.impendingDoom
    && arraysEqual(a.prngState, b.prngState);
}

export function enrich(definingState: DefiningGameState) {
  const defs = computed(() => BAKED_DEFINITIONS_BY_VICTORY_LANDMARK[definingState.victoryLocationYamlKey]);
  const locationIsChecked = computed<Readonly<BitArray>>(() => {
    const { allLocations } = defs();
    const locationIsChecked = new BitArray(allLocations.length);
    for (const loc of definingState.checkedLocations) {
      locationIsChecked[loc] = 1;
    }
    return locationIsChecked;
  });
  const hasCompletedGoal = computed(() => !!locationIsChecked()[victoryLocation()]);
  const allLocationsAreChecked = computed(() => hasCompletedGoal() && definingState.checkedLocations.size === defs().allLocations.length);
  const receivedUniqueItems = computed<ReadonlySet<AutopelagoUniqueItemKey>>(() => {
    const s = new Set<AutopelagoUniqueItemKey>();
    const lkp = definingState.uniqueItemsByNetworkId;
    for (const rec of definingState.receivedItemNetworkIds) {
      const item = lkp.get(rec);
      if (item) {
        s.add(item);
      }
    }
    return s;
  });
  const ratCount = computed<number>(() => {
    const lkp = definingState.ratCountByItemNetworkId;
    let ratCount = 0;
    for (const item of definingState.receivedItemNetworkIds) {
      const count = lkp.get(item);
      if (typeof count === 'number') {
        ratCount += count;
      }
    }
    return ratCount;
  });
  const victoryLocation = computed(() => {
    const { victoryLocationsByYamlKey } = defs();
    const victoryLocationYamlKey = definingState.victoryLocationYamlKey;
    const victoryLocation = victoryLocationsByYamlKey.get(victoryLocationYamlKey);
    if (victoryLocation === undefined) {
      throw new Error(`unknown victory location: ${victoryLocationYamlKey}. this is a programming error!`);
    }
    return victoryLocation;
  });
  const regionLocks = computed<RegionLocks>(() => {
    const { allRegions, startRegion } = defs();
    const isSatisfied = buildRequirementIsSatisfied(receivedUniqueItems(), ratCount(), allLocationsAreChecked());
    const regionIsHardLocked = new BitArray(allRegions.length);
    const regionIsLandmarkWithRequirementSatisfied = new BitArray(allRegions.length);
    const regionIsLandmarkWithRequirementUnsatisfied = new BitArray(allRegions.length);
    for (let i = 0; i < allRegions.length; i++) {
      regionIsHardLocked[i] = 1;
      const region = allRegions[i];
      if ('requirement' in region) {
        if (isSatisfied(region.requirement)) {
          regionIsLandmarkWithRequirementSatisfied[i] = 1;
        }
        else {
          regionIsLandmarkWithRequirementUnsatisfied[i] = 1;
        }
      }
    }
    const visited = new BitArray(allRegions.length);
    const q = new Queue<number>();

    function tryEnqueue(r: number) {
      if (!visited[r]) {
        q.enqueue(r);
        visited[r] = 1;
      }
    }

    tryEnqueue(startRegion);
    for (let r = q.dequeue(); r !== undefined; r = q.dequeue()) {
      if (regionIsLandmarkWithRequirementUnsatisfied[r]) {
        continue;
      }
      regionIsHardLocked[r] = 0;
      const region = allRegions[r];
      for (const [r] of region.connected.all) {
        tryEnqueue(r);
      }
    }
    return {
      regionIsHardLocked,
      regionIsLandmarkWithRequirementSatisfied,
      regionIsLandmarkWithRequirementUnsatisfied,
    };
  }, { equal: regionLocksEqual });
  const regionIsHardLocked = computed(() => {
    return regionLocks().regionIsHardLocked;
  }, { equal: bitArraysEqual });
  const _clearedOrClearableLandmarks = computed<readonly number[]>(() => {
    const { regionIsHardLocked, regionIsLandmarkWithRequirementSatisfied } = regionLocks();
    const result: number[] = [];
    for (let i = 0; i < regionIsLandmarkWithRequirementSatisfied.length; i++) {
      if (regionIsLandmarkWithRequirementSatisfied[i] && !regionIsHardLocked[i]) {
        result.push(i);
      }
    }
    return result;
  }, { equal: arraysEqual });
  const locationIsUnclearedClearableLandmark = computed<Readonly<BitArray>>(() => {
    const { allLocations, allRegions } = defs();
    const { regionIsLandmarkWithRequirementSatisfied } = regionLocks();
    const _locationIsChecked = locationIsChecked();
    const result = new BitArray(allLocations.length);
    for (const region of allRegions) {
      if ('loc' in region && regionIsLandmarkWithRequirementSatisfied[region.key] && !_locationIsChecked[region.loc]) {
        result[region.loc] = 1;
      }
    }
    return result;
  }, { equal: bitArraysEqual });
  const desirability = computed<readonly number[]>(() =>
    determineDesirability({
      defs: defs(),
      receivedUniqueItems: receivedUniqueItems(),
      ratCount: ratCount(),
      victoryLocation: victoryLocation(),
      locationIsChecked: locationIsChecked(),
      isStartled: definingState.startledCounter > 0,
      hyperFocusLocation: definingState.hyperFocusLocation,
      userRequestedLocations: definingState.userRequestedLocations,
      auraDrivenLocations: definingState.auraDrivenLocations,
    }), { equal: arraysEqual });
  const targetLocationEvidence = computed<TargetLocationEvidence>(() => {
    if (definingState.startledCounter > 0) {
      return { isStartled: true } satisfies TargetLocationEvidence;
    }

    const hyperFocusLocation = definingState.hyperFocusLocation;
    if (hyperFocusLocation !== null) {
      if (regionIsHardLocked()[defs().allLocations[hyperFocusLocation].regionLocationKey[0]]) {
        return {
          isStartled: false,
          reachableHyperFocusLocation: hyperFocusLocation,
        } satisfies TargetLocationEvidence;
      }
    }

    const firstAuraDrivenLocation = definingState.auraDrivenLocations.first() ?? null;
    if (firstAuraDrivenLocation !== null) {
      return { isStartled: false, firstAuraDrivenLocation } satisfies TargetLocationEvidence;
    }
    const clearedOrClearableLandmarks = List(_clearedOrClearableLandmarks());
    const userRequestedLocations = definingState.userRequestedLocations;
    return userRequestedLocations.size === 0
      ? { isStartled: false, firstAuraDrivenLocation, clearedOrClearableLandmarks, userRequestedLocations: null }
      : { isStartled: false, firstAuraDrivenLocation, clearedOrClearableLandmarks, userRequestedLocations };
  }, { equal: targetLocationEvidenceEquals });
  const targetLocationDetail = computed<TargetLocationResult>(() => {
    return determineTargetLocation({
      defs: defs(),
      desirability: desirability(),
      locationIsUnclearedClearableLandmark: locationIsUnclearedClearableLandmark(),
      currentLocation: definingState.currentLocation,
    });
  }, { equal: targetLocationResultsEqual });
  const targetLocation = computed(() => {
    return targetLocationDetail().location;
  });
  const targetLocationReason = computed(() => {
    return targetLocationDetail().reason;
  });
  const targetLocationRoute = computed(() => {
    return targetLocationDetail().path;
  });
  const nextLocationTowardsTarget = computed(() => {
    const route = targetLocationRoute();
    return route[Math.min(route.indexOf(definingState.currentLocation) + 1, route.length - 1)];
  });
  const targetLocationChosenBecauseSmart = computed(() => {
    return !!(targetLocationReason() === 'aura-driven' && definingState.locationIsProgression[targetLocation()]);
  });
  const targetLocationChosenBecauseConspiratorial = computed(() => {
    return !!(targetLocationReason() === 'aura-driven' && definingState.locationIsTrap[targetLocation()]);
  });
  const canEventuallyAdvance = computed(() => {
    return !(
      allLocationsAreChecked()
      && targetLocationReason() === 'game-over'
      && definingState.currentLocation === targetLocation()
    );
  });
  const asStoredData = computed<AutopelagoStoredData>(() => ({
    foodFactor: definingState.foodFactor,
    luckFactor: definingState.luckFactor,
    energyFactor: definingState.energyFactor,
    styleFactor: definingState.styleFactor,
    distractionCounter: definingState.distractionCounter,
    startledCounter: definingState.startledCounter,
    hasConfidence: definingState.hasConfidence,
    mercyFactor: definingState.mercyFactor,
    sluggishCarryover: definingState.sluggishCarryover,
    processedReceivedItemCount: definingState.processedReceivedItemCount,
    currentLocation: definingState.currentLocation,
    hyperFocusLocation: definingState.hyperFocusLocation,
    auraDrivenLocations: definingState.auraDrivenLocations.toJS(),
    userRequestedLocations: definingState.userRequestedLocations.toJS().map(l => ({
      location: l.location,
      userSlot: l.userSlot,
    })),
    previousTargetLocationEvidence: targetLocationEvidenceToJSONSerializable(definingState.previousTargetLocationEvidence),
    impendingDoom: definingState.impendingDoom,
  }), { equal: storedDataEquals });
  const sampleMessage = computed(() => ({
    forChangedTarget: createWeightedSampler(definingState.messagesForChangedTarget),
    forEnterGoMode: createWeightedSampler(definingState.messagesForEnterGoMode),
    forEnterBK: createWeightedSampler(definingState.messagesForEnterBK),
    forRemindBK: createWeightedSampler(definingState.messagesForRemindBK),
    forExitBK: createWeightedSampler(definingState.messagesForExitBK),
    forCompletedGoal: createWeightedSampler(definingState.messagesForCompletedGoal),
    forImpendingDoom: createWeightedSampler(definingState.messagesForImpendingDoom),
  }));
  return {
    ...definingState,
    definingState: {
      lactoseIntolerant: definingState.lactoseIntolerant,
      victoryLocationYamlKey: definingState.victoryLocationYamlKey,
      uniqueItemsByNetworkId: definingState.uniqueItemsByNetworkId,
      aurasGrantedByItemNetworkId: definingState.aurasGrantedByItemNetworkId,
      ratCountByItemNetworkId: definingState.ratCountByItemNetworkId,
      locationIsProgression: definingState.locationIsProgression,
      locationIsTrap: definingState.locationIsTrap,
      messagesForChangedTarget: definingState.messagesForChangedTarget,
      messagesForEnterGoMode: definingState.messagesForEnterGoMode,
      messagesForEnterBK: definingState.messagesForEnterBK,
      messagesForRemindBK: definingState.messagesForRemindBK,
      messagesForExitBK: definingState.messagesForExitBK,
      messagesForCompletedGoal: definingState.messagesForCompletedGoal,
      messagesForImpendingDoom: definingState.messagesForImpendingDoom,
      sendDeathLink: definingState.sendDeathLink,
      deathDelaySeconds: definingState.deathDelaySeconds,
      foodFactor: definingState.foodFactor,
      luckFactor: definingState.luckFactor,
      energyFactor: definingState.energyFactor,
      styleFactor: definingState.styleFactor,
      distractionCounter: definingState.distractionCounter,
      startledCounter: definingState.startledCounter,
      hasConfidence: definingState.hasConfidence,
      mercyFactor: definingState.mercyFactor,
      sluggishCarryover: definingState.sluggishCarryover,
      processedReceivedItemCount: definingState.processedReceivedItemCount,
      currentLocation: definingState.currentLocation,
      hyperFocusLocation: definingState.hyperFocusLocation,
      auraDrivenLocations: definingState.auraDrivenLocations,
      userRequestedLocations: definingState.userRequestedLocations,
      previousTargetLocationEvidence: definingState.previousTargetLocationEvidence,
      receivedItemNetworkIds: definingState.receivedItemNetworkIds,
      checkedLocations: definingState.checkedLocations,
      prng: definingState.prng,
      outgoingCheckedLocations: definingState.outgoingCheckedLocations,
      outgoingAnimatableActions: definingState.outgoingAnimatableActions,
      outgoingMessages: definingState.outgoingMessages,
      outgoingAuraDrivenLocations: definingState.outgoingAuraDrivenLocations,
      outgoingDeathCause: definingState.outgoingDeathCause,
      impendingDoom: definingState.impendingDoom,
    },
    defs,
    locationIsChecked,
    hasCompletedGoal,
    allLocationsAreChecked,
    receivedUniqueItems,
    ratCount,
    victoryLocation,
    regionLocks,
    targetLocationEvidence,
    targetLocation,
    targetLocationReason,
    targetLocationChosenBecauseSmart,
    targetLocationChosenBecauseConspiratorial,
    targetLocationRoute,
    nextLocationTowardsTarget,
    canEventuallyAdvance,
    asStoredData,
    sampleMessage,
  };
}

export function normalize(definingState: DefiningGameState): DefiningGameState {
  const checkedLocations = definingState.checkedLocations;
  const auraDrivenLocations = definingState.auraDrivenLocations;
  const uncheckedAuraDrivenLocations = auraDrivenLocations.filter(l => !checkedLocations.has(l));
  if (uncheckedAuraDrivenLocations.size === auraDrivenLocations.size) {
    return definingState;
  }
  return {
    ...definingState,
    auraDrivenLocations: uncheckedAuraDrivenLocations,
  };
}
