import { computed, isSignal, type Signal } from '@angular/core';
import { storedDataEquals, userRequestedLocationListsEqual } from '../data/slot-data';
import { arraysEqual, bitArraysEqual, immutableSetsEqual, listsEqual, setsEqual } from '../utils/equal-helpers';
import type { DefiningGameState } from './defining-state';
import { targetLocationResultsEqual } from './location-routing';
import { regionLocks as $regionLocks, regionLocksEqual } from './region-locks';
import {
  allLocationsAreChecked as $allLocationsAreChecked,
  asStoredData as $asStoredData,
  canEventuallyAdvance as $canEventuallyAdvance,
  clearedOrClearableLandmarks as $clearedOrClearableLandmarks,
  desirability as $desirability,
  hasCompletedGoal as $hasCompletedGoal,
  locationIsChecked as $locationIsChecked,
  locationIsUnclearedClearableLandmark as $locationIsUnclearedClearableLandmark,
  ratCount as $ratCount,
  receivedUniqueItems as $receivedUniqueItems,
  sampleMessage as $sampleMessage,
  targetLocationChosenBecauseConspiratorial as $targetLocationChosenBecauseConspiratorial,
  targetLocationChosenBecauseSmart as $targetLocationChosenBecauseSmart,
  targetLocationEvidence as $targetLocationEvidence,
  targetLocationResult as $targetLocationResult,
  victoryLocation as $victoryLocation,
} from './state-helpers';
import { targetLocationEvidenceEquals } from './target-location-evidence';

export type FullState = ReturnType<typeof makeFullRaw>;
export type FullStateSignals = ReturnType<typeof makeFullSignals>;

export function makeFull(state: DefiningGameState): FullState;
export function makeFull(state: Signal<DefiningGameState>): FullStateSignals;
export function makeFull(state: DefiningGameState | Signal<DefiningGameState>) {
  return isSignal(state)
    ? makeFullSignals(state)
    : makeFullRaw(state);
}

function makeFullRaw(state: DefiningGameState) {
  state = {
    defs: state.defs,
    lactoseIntolerant: state.lactoseIntolerant,
    victoryLocationYamlKey: state.victoryLocationYamlKey,
    uniqueItemsByNetworkId: state.uniqueItemsByNetworkId,
    aurasGrantedByItemNetworkId: state.aurasGrantedByItemNetworkId,
    ratCountByItemNetworkId: state.ratCountByItemNetworkId,
    locationIsProgression: state.locationIsProgression,
    locationIsTrap: state.locationIsTrap,
    messagesForChangedTarget: state.messagesForChangedTarget,
    messagesForEnterGoMode: state.messagesForEnterGoMode,
    messagesForEnterBK: state.messagesForEnterBK,
    messagesForRemindBK: state.messagesForRemindBK,
    messagesForExitBK: state.messagesForExitBK,
    messagesForCompletedGoal: state.messagesForCompletedGoal,
    messagesForImpendingDoom: state.messagesForImpendingDoom,
    sendDeathLink: state.sendDeathLink,
    deathDelaySeconds: state.deathDelaySeconds,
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
    auraDrivenLocations: state.auraDrivenLocations,
    userRequestedLocations: state.userRequestedLocations,
    previousTargetLocationEvidence: state.previousTargetLocationEvidence,
    receivedItemNetworkIds: state.receivedItemNetworkIds,
    checkedLocations: state.checkedLocations,
    prng: state.prng,
    outgoingCheckedLocations: state.outgoingCheckedLocations,
    outgoingAnimatableActions: state.outgoingAnimatableActions,
    outgoingMessages: state.outgoingMessages,
    outgoingAuraDrivenLocations: state.outgoingAuraDrivenLocations,
    outgoingDeathCause: state.outgoingDeathCause,
    impendingDoom: state.impendingDoom,
  };
  const victoryLocation = $victoryLocation({ state });
  const hasCompletedGoal = $hasCompletedGoal({ state, victoryLocation });
  const allLocationsAreChecked = $allLocationsAreChecked({ state, hasCompletedGoal });
  const receivedUniqueItems = $receivedUniqueItems({ state });
  const ratCount = $ratCount({ state });
  const locationIsChecked = $locationIsChecked({ state });
  const desirability = $desirability({ state, receivedUniqueItems, ratCount, victoryLocation, locationIsChecked });
  const regionLocks = $regionLocks({ state, receivedUniqueItems, ratCount, allLocationsAreChecked });
  const locationIsUnclearedClearableLandmark = $locationIsUnclearedClearableLandmark({ state, regionLocks, locationIsChecked });
  const targetLocationResult = $targetLocationResult({ state, desirability, locationIsUnclearedClearableLandmark });
  const canEventuallyAdvance = $canEventuallyAdvance({ state, allLocationsAreChecked, targetLocationResult });
  const clearedOrClearableLandmarks = $clearedOrClearableLandmarks({ regionLocks });
  const targetLocationEvidence = $targetLocationEvidence({ state, regionLocks, clearedOrClearableLandmarks });
  const targetLocationChosenBecauseSmart = $targetLocationChosenBecauseSmart({ state, targetLocationResult });
  const targetLocationChosenBecauseConspiratorial = $targetLocationChosenBecauseConspiratorial({ state, targetLocationResult });
  const asStoredData = $asStoredData({ state });
  const sampleMessage = $sampleMessage({ state });
  return {
    state,
    ...state,
    victoryLocation,
    hasCompletedGoal,
    allLocationsAreChecked,
    receivedUniqueItems,
    ratCount,
    locationIsChecked,
    desirability,
    regionLocks,
    locationIsUnclearedClearableLandmark,
    targetLocationResult,
    canEventuallyAdvance,
    clearedOrClearableLandmarks,
    targetLocationEvidence,
    targetLocationChosenBecauseSmart,
    targetLocationChosenBecauseConspiratorial,
    asStoredData,
    sampleMessage,
  };
}

function makeFullSignals(state: Signal<DefiningGameState>) {
  const victoryLocation = computed(() => $victoryLocation({ state: state() }));
  const hasCompletedGoal = computed(() => $hasCompletedGoal({ state: state(), victoryLocation: victoryLocation() }));
  const allLocationsAreChecked = computed(() => $allLocationsAreChecked({ state: state(), hasCompletedGoal: hasCompletedGoal() }));
  const receivedUniqueItems = computed(() => $receivedUniqueItems({ state: state() }), { equal: setsEqual });
  const ratCount = computed(() => $ratCount({ state: state() }));
  const locationIsChecked = computed(() => $locationIsChecked({ state: state() }), { equal: bitArraysEqual });
  const desirability = computed(() => $desirability({ state: state(), receivedUniqueItems: receivedUniqueItems(), ratCount: ratCount(), victoryLocation: victoryLocation(), locationIsChecked: locationIsChecked() }), { equal: arraysEqual });
  const regionLocks = computed(() => $regionLocks({ state: state(), receivedUniqueItems: receivedUniqueItems(), ratCount: ratCount(), allLocationsAreChecked: allLocationsAreChecked() }), { equal: regionLocksEqual });
  const locationIsUnclearedClearableLandmark = computed(() => $locationIsUnclearedClearableLandmark({ state: state(), regionLocks: regionLocks(), locationIsChecked: locationIsChecked() }), { equal: bitArraysEqual });
  const targetLocationResult = computed(() => $targetLocationResult({ state: state(), desirability: desirability(), locationIsUnclearedClearableLandmark: locationIsUnclearedClearableLandmark() }), { equal: targetLocationResultsEqual });
  const canEventuallyAdvance = computed(() => $canEventuallyAdvance({ state: state(), allLocationsAreChecked: allLocationsAreChecked(), targetLocationResult: targetLocationResult() }));
  const clearedOrClearableLandmarks = computed(() => $clearedOrClearableLandmarks({ regionLocks: regionLocks() }), { equal: listsEqual });
  const targetLocationEvidence = computed(() => $targetLocationEvidence({ state: state(), regionLocks: regionLocks(), clearedOrClearableLandmarks: clearedOrClearableLandmarks() }), { equal: targetLocationEvidenceEquals });
  const targetLocationChosenBecauseSmart = computed(() => $targetLocationChosenBecauseSmart({ state: state(), targetLocationResult: targetLocationResult() }));
  const targetLocationChosenBecauseConspiratorial = computed(() => $targetLocationChosenBecauseConspiratorial({ state: state(), targetLocationResult: targetLocationResult() }));
  const asStoredData = computed(() => $asStoredData({ state: state() }), { equal: storedDataEquals });
  const sampleMessage = computed(() => $sampleMessage({ state: state() }));
  return {
    state,
    defs: computed(() => state().defs),
    lactoseIntolerant: computed(() => state().lactoseIntolerant),
    victoryLocationYamlKey: computed(() => state().victoryLocationYamlKey),
    uniqueItemsByNetworkId: computed(() => state().uniqueItemsByNetworkId),
    aurasGrantedByItemNetworkId: computed(() => state().aurasGrantedByItemNetworkId),
    ratCountByItemNetworkId: computed(() => state().ratCountByItemNetworkId),
    locationIsProgression: computed(() => state().locationIsProgression),
    locationIsTrap: computed(() => state().locationIsTrap),
    messagesForChangedTarget: computed(() => state().messagesForChangedTarget),
    messagesForEnterGoMode: computed(() => state().messagesForEnterGoMode),
    messagesForEnterBK: computed(() => state().messagesForEnterBK),
    messagesForRemindBK: computed(() => state().messagesForRemindBK),
    messagesForExitBK: computed(() => state().messagesForExitBK),
    messagesForCompletedGoal: computed(() => state().messagesForCompletedGoal),
    messagesForImpendingDoom: computed(() => state().messagesForImpendingDoom),
    sendDeathLink: computed(() => state().sendDeathLink),
    deathDelaySeconds: computed(() => state().deathDelaySeconds),
    foodFactor: computed(() => state().foodFactor),
    luckFactor: computed(() => state().luckFactor),
    energyFactor: computed(() => state().energyFactor),
    styleFactor: computed(() => state().styleFactor),
    distractionCounter: computed(() => state().distractionCounter),
    startledCounter: computed(() => state().startledCounter),
    hasConfidence: computed(() => state().hasConfidence),
    mercyFactor: computed(() => state().mercyFactor),
    sluggishCarryover: computed(() => state().sluggishCarryover),
    processedReceivedItemCount: computed(() => state().processedReceivedItemCount),
    currentLocation: computed(() => state().currentLocation),
    hyperFocusLocation: computed(() => state().hyperFocusLocation),
    auraDrivenLocations: computed(() => state().auraDrivenLocations, { equal: listsEqual }),
    userRequestedLocations: computed(() => state().userRequestedLocations, { equal: userRequestedLocationListsEqual }),
    previousTargetLocationEvidence: computed(() => state().previousTargetLocationEvidence, { equal: targetLocationEvidenceEquals }),
    receivedItemNetworkIds: computed(() => state().receivedItemNetworkIds, { equal: listsEqual }),
    checkedLocations: computed(() => state().checkedLocations, { equal: immutableSetsEqual }),
    prng: computed(() => state().prng),
    outgoingCheckedLocations: computed(() => state().outgoingCheckedLocations),
    outgoingAnimatableActions: computed(() => state().outgoingAnimatableActions),
    outgoingMessages: computed(() => state().outgoingMessages),
    outgoingAuraDrivenLocations: computed(() => state().outgoingAuraDrivenLocations),
    outgoingDeathCause: computed(() => state().outgoingDeathCause),
    impendingDoom: computed(() => state().impendingDoom),
    victoryLocation,
    hasCompletedGoal,
    allLocationsAreChecked,
    receivedUniqueItems,
    ratCount,
    locationIsChecked,
    desirability,
    regionLocks,
    locationIsUnclearedClearableLandmark,
    targetLocationResult,
    canEventuallyAdvance,
    clearedOrClearableLandmarks,
    targetLocationEvidence,
    targetLocationChosenBecauseSmart,
    targetLocationChosenBecauseConspiratorial,
    asStoredData,
    sampleMessage,
    full: computed(() => makeFullRaw(state())),
  };
}
