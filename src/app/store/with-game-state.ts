import type { PlayersManager } from '@airbreather/archipelago.js';
import { computed, effect, type Signal } from '@angular/core';
import { patchState, signalStoreFeature, withComputed, withHooks, withMethods, withState } from '@ngrx/signals';
import type { Message } from '../archipelago-client';
import type { DefiningGameState } from '../game/defining-state';
import { enrich, normalize } from '../game/enriched-state';
import { createInitialState } from '../game/initial-state';
import { processMessage } from '../game/process-message';
import { killPlayerBegin, killPlayerEnd } from '../game/rat-poison';
import { receiveItems } from '../game/receive-items';
import { advance } from '../game/tick';
import { addUserRequestedLocation } from '../game/user-location-requests';

type GameStateStore = { [S in keyof DefiningGameState]: Signal<DefiningGameState[S]> };
function getGameState(store: GameStateStore): DefiningGameState {
  return {
    lactoseIntolerant: store.lactoseIntolerant(),
    victoryLocationYamlKey: store.victoryLocationYamlKey(),
    uniqueItemsByNetworkId: store.uniqueItemsByNetworkId(),
    aurasGrantedByItemNetworkId: store.aurasGrantedByItemNetworkId(),
    ratCountByItemNetworkId: store.ratCountByItemNetworkId(),
    locationIsProgression: store.locationIsProgression(),
    locationIsTrap: store.locationIsTrap(),
    messagesForChangedTarget: store.messagesForChangedTarget(),
    messagesForEnterGoMode: store.messagesForEnterGoMode(),
    messagesForEnterBK: store.messagesForEnterBK(),
    messagesForRemindBK: store.messagesForRemindBK(),
    messagesForExitBK: store.messagesForExitBK(),
    messagesForCompletedGoal: store.messagesForCompletedGoal(),
    messagesForImpendingDoom: store.messagesForImpendingDoom(),
    sendDeathLink: store.sendDeathLink(),
    deathDelaySeconds: store.deathDelaySeconds(),
    foodFactor: store.foodFactor(),
    luckFactor: store.luckFactor(),
    energyFactor: store.energyFactor(),
    styleFactor: store.styleFactor(),
    distractionCounter: store.distractionCounter(),
    startledCounter: store.startledCounter(),
    hasConfidence: store.hasConfidence(),
    mercyFactor: store.mercyFactor(),
    sluggishCarryover: store.sluggishCarryover(),
    processedReceivedItemCount: store.processedReceivedItemCount(),
    currentLocation: store.currentLocation(),
    hyperFocusLocation: store.hyperFocusLocation(),
    auraDrivenLocations: store.auraDrivenLocations(),
    userRequestedLocations: store.userRequestedLocations(),
    previousTargetLocationEvidence: store.previousTargetLocationEvidence(),
    receivedItemNetworkIds: store.receivedItemNetworkIds(),
    checkedLocations: store.checkedLocations(),
    prng: store.prng(),
    outgoingCheckedLocations: store.outgoingCheckedLocations(),
    outgoingAnimatableActions: store.outgoingAnimatableActions(),
    outgoingMessages: store.outgoingMessages(),
    outgoingAuraDrivenLocations: store.outgoingAuraDrivenLocations(),
    impendingDoom: store.impendingDoom(),
    outgoingDeathCause: store.outgoingDeathCause(),
  };
}

export function withGameState() {
  return signalStoreFeature(
    withState(createInitialState()),
    withComputed((store) => {
      const gameState = computed(() => getGameState(store));
      const enrichedGameState = computed(() => enrich(normalize(gameState())));
      return {
        gameState,
        enrichedGameState,
        defs: computed(() => enrichedGameState().defs()),
        isStartled: computed(() => enrichedGameState().isStartled()),
        locationIsChecked: computed(() => enrichedGameState().locationIsChecked()),
        hasCompletedGoal: computed(() => enrichedGameState().hasCompletedGoal()),
        allLocationsAreChecked: computed(() => enrichedGameState().allLocationsAreChecked()),
        receivedUniqueItems: computed(() => enrichedGameState().receivedUniqueItems()),
        ratCount: computed(() => enrichedGameState().ratCount()),
        victoryLocation: computed(() => enrichedGameState().victoryLocation()),
        regionLocks: computed(() => enrichedGameState().regionLocks()),
        targetLocationEvidence: computed(() => enrichedGameState().targetLocationEvidence()),
        targetLocation: computed(() => enrichedGameState().targetLocation()),
        targetLocationReason: computed(() => enrichedGameState().targetLocationReason()),
        targetLocationChosenBecauseSmart: computed(() => enrichedGameState().targetLocationChosenBecauseSmart()),
        targetLocationChosenBecauseConspiratorial: computed(() => enrichedGameState().targetLocationChosenBecauseConspiratorial()),
        targetLocationRoute: computed(() => enrichedGameState().targetLocationRoute()),
        nextLocationTowardsTarget: computed(() => enrichedGameState().nextLocationTowardsTarget()),
        canEventuallyAdvance: computed(() => enrichedGameState().canEventuallyAdvance()),
        asStoredData: computed(() => enrichedGameState().asStoredData()),
        sampleMessage: computed(() => enrichedGameState().sampleMessage()),
      };
    }),
    withMethods((store) => {
      return {
        addUserRequestedLocation(userSlot: number, location: number) {
          const result = addUserRequestedLocation(store.gameState(), userSlot, location);
          patchState(store, result.newState);
          // @ts-expect-error this is going away entirely; for now, keep the contract identical.
          delete result.newState;
          type RemoveKey<T, K extends PropertyKey> = T extends unknown
            ? { [P in Exclude<keyof T, K>]: T[P] }
            : never;
          return result as RemoveKey<typeof result, 'newState'>;
        },
        killPlayerBegin() {
          patchState(store, killPlayerBegin(store.enrichedGameState()));
        },
        killPlayerEnd(cause: string | null) {
          patchState(store, killPlayerEnd(store.gameState(), cause));
        },
        setOrClearHyperFocus(location: number) {
          patchState(store, ({ hyperFocusLocation }) => ({ hyperFocusLocation: hyperFocusLocation === location ? null : location }));
        },
        receiveItems(items: Iterable<number>) {
          patchState(store, receiveItems(store.enrichedGameState(), items));
        },
        consumeOutgoingAnimatableActions() {
          const outgoingAnimatableActions = store.outgoingAnimatableActions();
          if (outgoingAnimatableActions.size > 0) {
            patchState(store, { outgoingAnimatableActions: outgoingAnimatableActions.clear() });
          }
          return outgoingAnimatableActions;
        },
        processMessage(msg: Message, players: PlayersManager) {
          patchState(store, processMessage(store.enrichedGameState(), msg, players));
        },
        advance() {
          patchState(store, advance(store.enrichedGameState()));
        },
      };
    }),
    withHooks({
      onInit(store) {
        effect(() => {
          const checkedLocations = store.checkedLocations();
          const auraDrivenLocations = store.auraDrivenLocations();
          const uncheckedAuraDrivenLocations = auraDrivenLocations.filter(l => !checkedLocations.has(l));
          if (uncheckedAuraDrivenLocations.size !== auraDrivenLocations.size) {
            patchState(store, { auraDrivenLocations: uncheckedAuraDrivenLocations });
          }
        });
      },
    }),
  );
}
