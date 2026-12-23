import {
  type ClientStatus,
  clientStatuses,
  type Player,
  type PlayersManager,
  type SayPacket,
} from '@airbreather/archipelago.js';
import { computed, effect, type Signal } from '@angular/core';

import {
  patchState,
  signalStore,
  withComputed,
  withHooks,
  withMethods,
  withState,
} from '@ngrx/signals';
import { List, Set as ImmutableSet } from 'immutable';
import type { Message } from '../archipelago-client';
import type { AutopelagoUniqueItemKey } from '../data/items';
import {
  type AutopelagoAura,
  BAKED_DEFINITIONS_BY_VICTORY_LANDMARK,
  VICTORY_LOCATION_NAME_LOOKUP,
} from '../data/resolved-definitions';
import { type AutopelagoClientAndData, isLegacySlotData } from '../data/slot-data';
import type { DefiningGameState } from '../game/defining-state';
import { enrich, normalize } from '../game/enriched-state';
import { createInitialState } from '../game/initial-state';
import { processMessage } from '../game/process-message';
import { killPlayerBegin, killPlayerEnd } from '../game/rat-poison';
import { receiveItems } from '../game/receive-items';
import { targetLocationEvidenceFromJSONSerializable } from '../game/target-location-evidence';
import { advance } from '../game/tick';
import { weightedArraysEqual } from '../utils/equal-helpers';
import { makePlayerToken } from '../utils/make-player-token';
import { shuffle } from '../utils/shuffle';
import { strictObjectEntries } from '../utils/types';
import { toWeighted } from '../utils/weighted-sampler';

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

const messagesSlice = Symbol();
const ONLINE_AND_NOT_GOALED_STATUSES = new Set<ClientStatus>([clientStatuses.connected, clientStatuses.ready, clientStatuses.playing]);
export const GameStore = signalStore(
  withState({
    ...createInitialState(),
    game: null as AutopelagoClientAndData | null,
    processedMessageCount: 0,
  }),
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
  withMethods(store => ({
    init(game: AutopelagoClientAndData) {
      const { client, pkg, slotData, storedData, locationIsProgression, locationIsTrap } = game;
      const victoryLocationYamlKey = VICTORY_LOCATION_NAME_LOOKUP[slotData.victory_location_name];

      const locationNameLookup = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK[victoryLocationYamlKey].locationNameLookup;
      const checkedLocations = client.room.checkedLocations.map(l => locationNameLookup.get(pkg.reverseLocationTable[l]) ?? -1);
      const defs = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK[victoryLocationYamlKey];
      if (defs.moonCommaThe !== null && checkedLocations.length >= (defs.allLocations.length - 1)) {
        checkedLocations.push(defs.moonCommaThe.location);
      }
      const uniqueItemsByNetworkId = new Map<number, AutopelagoUniqueItemKey>();
      for (const [name, networkId] of strictObjectEntries(pkg.itemTable)) {
        const uniqueItemKey = defs.uniqueItemNameLookup.get(name);
        if (typeof uniqueItemKey === 'string') {
          uniqueItemsByNetworkId.set(networkId, uniqueItemKey);
        }
      }
      let aurasGrantedByItemNetworkId: Map<number, readonly AutopelagoAura[]>;
      let ratCountByItemNetworkId: Map<number, number>;
      let messagesForImpendingDoom: ReturnType<typeof toWeighted<string>> | null = null;
      let deathDelaySeconds = NaN;
      let sendDeathLink = false;
      if (isLegacySlotData(slotData)) {
        // death link wasn't supported until 1.1.0
        client.deathLink.disableDeathLink();

        // prior to 1.0.0, the client and APWorld needed to agree on all items that existed and what
        // they did, and the client would just ignore certain auras according to the config. we need
        // to be able to work with such worlds as well (this is just the tradeoff we have to make to
        // support only the live version at any moment). to that end, this is the one place where we
        // construct a live-alike version of everything using what we would previously have to infer
        const enabledAuras = new Set<AutopelagoAura>([...slotData.enabled_buffs, ...slotData.enabled_traps]);
        aurasGrantedByItemNetworkId = new Map<number, readonly AutopelagoAura[]>();
        ratCountByItemNetworkId = new Map<number, number>();
        for (const [name, networkId] of strictObjectEntries(pkg.itemTable)) {
          const uniqueItemKey = defs.uniqueItemNameLookup.get(name);
          if (typeof uniqueItemKey === 'string') {
            uniqueItemsByNetworkId.set(networkId, uniqueItemKey);
          }
          const aurasGranted = defs.bakedAurasGrantedByItemForCompatOnly.get(name);
          if (aurasGranted) {
            aurasGrantedByItemNetworkId.set(networkId, aurasGranted.filter(a => enabledAuras.has(a)));
          }
          const ratCount = defs.bakedRatCountByItemForCompatOnly.get(name);
          if (typeof ratCount === 'number') {
            ratCountByItemNetworkId.set(networkId, ratCount);
          }
        }
      }
      else {
        aurasGrantedByItemNetworkId = new Map(strictObjectEntries(slotData.auras_by_item_id)
          .map(([networkId, aurasGranted]) => [Number(networkId), aurasGranted]));
        ratCountByItemNetworkId = new Map(strictObjectEntries(slotData.rat_counts_by_item_id)
          .map(([networkId, ratCount]) => [Number(networkId), ratCount]));

        if (slotData.added_in_1_1_0) {
          if (slotData.added_in_1_1_0.death_link) {
            sendDeathLink = true;
            client.deathLink.on('deathReceived', () => {
              patchState(store, ({ outgoingAnimatableActions }) => ({
                outgoingAnimatableActions: outgoingAnimatableActions.push({ type: 'death', cause: 'death-link' }),
              }));
            });
          }
          else {
            client.deathLink.disableDeathLink();
          }
          // regardless of if death link is enabled or not, the death delay timer still happens.
          deathDelaySeconds = slotData.added_in_1_1_0.death_delay_seconds;
          messagesForImpendingDoom = toWeighted(slotData.added_in_1_1_0.msg_impending_doom);
        }
        else {
          client.deathLink.disableDeathLink();
        }
      }
      patchState(store, {
        ...storedData,
        game,
        lactoseIntolerant: slotData.lactose_intolerant,
        victoryLocationYamlKey,
        uniqueItemsByNetworkId,
        aurasGrantedByItemNetworkId,
        ratCountByItemNetworkId,
        locationIsProgression,
        locationIsTrap,
        messagesForChangedTarget: toWeighted(slotData.msg_changed_target),
        messagesForEnterGoMode: toWeighted(slotData.msg_enter_go_mode),
        messagesForEnterBK: toWeighted(slotData.msg_enter_bk),
        messagesForRemindBK: toWeighted(slotData.msg_remind_bk),
        messagesForExitBK: toWeighted(slotData.msg_exit_bk),
        messagesForCompletedGoal: toWeighted(slotData.msg_completed_goal),
        messagesForImpendingDoom,
        deathDelaySeconds,
        sendDeathLink,
        hyperFocusLocation: 'hyperFocusLocation' in storedData ? storedData.hyperFocusLocation : null,
        auraDrivenLocations: List(storedData.auraDrivenLocations),
        userRequestedLocations: List(storedData.userRequestedLocations),
        receivedItemNetworkIds: List<number>(),
        checkedLocations: ImmutableSet(checkedLocations),
        previousTargetLocationEvidence: targetLocationEvidenceFromJSONSerializable(storedData.previousTargetLocationEvidence),
        outgoingAnimatableActions: List(),
        impendingDoom: false,
        outgoingDeathCause: storedData.impendingDoom
          ? '{PLAYER_ALIAS} tried to cheat death.'
          : null,
      });

      store.receiveItems(client.items.received.map(i => i.id));
      client.items.on('itemsReceived', (items) => {
        store.receiveItems(items.map(i => i.id));
      });

      client.room.on('locationsChecked', (locations) => {
        patchState(store, ({ checkedLocations, outgoingAnimatableActions }) => {
          checkedLocations = checkedLocations.withMutations((c) => {
            outgoingAnimatableActions = outgoingAnimatableActions.withMutations((a) => {
              const newlyCheckedLocations: number[] = [];
              for (const serverLocationId of locations) {
                const location = locationNameLookup.get(pkg.reverseLocationTable[serverLocationId]) ?? -1;
                const sizeBefore = c.size;
                c.add(location);
                if (c.size > sizeBefore) {
                  newlyCheckedLocations.push(location);
                }
              }
              if (newlyCheckedLocations.length > 0) {
                a.push({ type: 'check-locations', locations: newlyCheckedLocations });
              }
            });
          });
          return {
            checkedLocations,
            outgoingAnimatableActions,
          };
        });
      });
    },
  })),
  withComputed((store) => {
    const bestEffortRandomPlayers = computed(() => {
      const game = store.game();
      if (game === null) {
        return List<Player>();
      }

      const otherRealPlayers = game.playersWithStatus().filter(p => !p.isSelf && p.player.slot !== 0);
      if (otherRealPlayers.isEmpty()) {
        // solo game.
        return List([game.client.players.self]);
      }

      // "definitely online" as opposed to those who have goaled so we can't tell the difference.
      const definitelyOnlinePlayers = otherRealPlayers.filter(p => p.status !== null && ONLINE_AND_NOT_GOALED_STATUSES.has(p.status));
      return definitelyOnlinePlayers.isEmpty()
        ? otherRealPlayers.map(p => p.player)
        : definitelyOnlinePlayers.map(p => p.player);
    });
    function _messageTemplate(message: string) {
      if (!message.includes('{RANDOM_PLAYER}')) {
        return message;
      }

      const randomPlayers = bestEffortRandomPlayers();
      if (randomPlayers.isEmpty()) {
        // don't spend too long thinking about a good answer here. it's only possible EXTREMELY
        // early during initialization, and there shouldn't be any reason to call us during those
        // points anyway, so it really doesn't matter.
        return message;
      }

      // list each player at least once before repeating any.
      let currentRandomPlayerBag: Player[] = [];
      return message.replaceAll('{RANDOM_PLAYER}', () => {
        if (currentRandomPlayerBag.length === 0) {
          currentRandomPlayerBag = shuffle([...randomPlayers]);
        }
        const player = currentRandomPlayerBag.pop();
        if (player === undefined) {
          throw new Error('pop should have returned something here. this is a programming error');
        }
        return player.alias;
      });
    }
    function _wrapMessageTemplate<T extends unknown[]>(f: ((...args: T) => string) | null) {
      return f === null
        ? null
        : (...args: T) => _messageTemplate(f(...args));
    }
    return {
      playerToken: computed(() => {
        const game = store.game();
        if (game === null) {
          return null;
        }

        const { playerIcon, playerColor } = game.connectScreenState;
        return makePlayerToken(playerIcon, playerColor);
      }),
      sampleMessageFull: computed(() => {
        const sampleMessage = store.sampleMessage();
        return {
          forChangedTarget: _wrapMessageTemplate(sampleMessage.forChangedTarget),
          forEnterGoMode: _wrapMessageTemplate(sampleMessage.forEnterGoMode),
          forEnterBK: _wrapMessageTemplate(sampleMessage.forEnterBK),
          forRemindBK: _wrapMessageTemplate(sampleMessage.forRemindBK),
          forExitBK: _wrapMessageTemplate(sampleMessage.forExitBK),
          forCompletedGoal: _wrapMessageTemplate(sampleMessage.forCompletedGoal),
          forImpendingDoom: _wrapMessageTemplate(sampleMessage.forImpendingDoom),
          [messagesSlice]: {
            messagesForChangedTarget: store.messagesForChangedTarget(),
            messagesForEnterGoMode: store.messagesForEnterGoMode(),
            messagesForEnterBK: store.messagesForEnterBK(),
            messagesForRemindBK: store.messagesForRemindBK(),
            messagesForExitBK: store.messagesForExitBK(),
            messagesForCompletedGoal: store.messagesForCompletedGoal(),
            messagesForImpendingDoom: store.messagesForImpendingDoom(),
          },
        };
      }, {
        equal: (a, b) => {
          const aMessages = a[messagesSlice];
          const bMessages = b[messagesSlice];
          if (aMessages.messagesForImpendingDoom === null) {
            if (bMessages.messagesForImpendingDoom !== null) {
              return false;
            }
          }
          else if (bMessages.messagesForImpendingDoom === null) {
            return false;
          }
          else if (!weightedArraysEqual(aMessages.messagesForImpendingDoom, bMessages.messagesForImpendingDoom)) {
            return false;
          }
          return ([
            'messagesForChangedTarget',
            'messagesForEnterGoMode',
            'messagesForEnterBK',
            'messagesForRemindBK',
            'messagesForExitBK',
            'messagesForCompletedGoal',
          ] as const).every(k => weightedArraysEqual(aMessages[k], bMessages[k]));
        },
      }),
    };
  }),
  withHooks({
    onInit(store) {
      effect(() => {
        const game = store.game();
        if (!game) {
          return;
        }

        const defs = store.defs();
        const outgoingCheckedLocations = store.outgoingCheckedLocations().filter(l => l !== defs.moonCommaThe?.location);
        if (outgoingCheckedLocations.size > 0) {
          const locationNameLookup = game.pkg.locationTable;
          game.client.check(...outgoingCheckedLocations.map(l => locationNameLookup[defs.allLocations[l].name]));
          patchState(store, { outgoingCheckedLocations: outgoingCheckedLocations.clear() });
        }
      });

      const goalEffect = effect(() => {
        const game = store.game();
        if (!game) {
          return;
        }

        const sampleMessage = store.sampleMessageFull().forCompletedGoal;
        if (sampleMessage === null) {
          return;
        }

        if (!store.hasCompletedGoal()) {
          return;
        }

        game.client.goal();
        const { sendChatMessages, forOneTimeEvents } = game.connectScreenState;
        patchState(store, ({ outgoingMessages }) => ({
          outgoingMessages: sendChatMessages && forOneTimeEvents
            ? outgoingMessages.push(sampleMessage(Math.random()))
            : outgoingMessages,
        }));

        goalEffect.destroy();
      });

      effect(() => {
        const game = store.game();
        if (!game) {
          return;
        }

        const client = game.client;
        const players = client.players;
        let processedMessageCount = store.processedMessageCount();
        for (const message of game.messageLog().skip(processedMessageCount)) {
          store.processMessage(message, players);
          ++processedMessageCount;
        }
        patchState(store, { processedMessageCount });
      });

      effect(() => {
        const game = store.game();
        if (!game) {
          return;
        }

        const client = game.client;
        const outgoingMessages = store.outgoingMessages();
        if (outgoingMessages.size === 0) {
          return;
        }

        client.socket.send(...outgoingMessages.map(msg => ({
          cmd: 'Say',
          text: msg,
        } satisfies SayPacket)));
        patchState(store, {
          outgoingMessages: outgoingMessages.clear(),
        });
      });

      effect(() => {
        const outgoingDeathCause = store.outgoingDeathCause();
        if (outgoingDeathCause === null) {
          return;
        }

        if (store.sendDeathLink()) {
          const game = store.game();
          if (!game) {
            return;
          }

          const client = game.client;
          client.deathLink.sendDeathLink(client.players.self.alias, outgoingDeathCause.replaceAll(/\{PLAYER_ALIAS}/g, client.players.self.alias));
        }
        patchState(store, { outgoingDeathCause: null });
      });

      effect(() => {
        const game = store.game();
        if (game === null) {
          return;
        }

        const { allLocations } = store.defs();
        const sampleMessage = store.sampleMessageFull().forChangedTarget;
        if (sampleMessage === null) {
          return;
        }

        if (store.outgoingAuraDrivenLocations().size === 0 || !store.canEventuallyAdvance()) {
          return;
        }

        patchState(store, ({ outgoingAuraDrivenLocations, outgoingMessages }) => {
          if (outgoingAuraDrivenLocations.size === 0) {
            return { };
          }

          const { sendChatMessages, whenTargetChanges } = game.connectScreenState;
          if (!(sendChatMessages && whenTargetChanges)) {
            return {
              outgoingAuraDrivenLocations: outgoingAuraDrivenLocations.clear(),
            };
          }

          return {
            outgoingAuraDrivenLocations: outgoingAuraDrivenLocations.clear(),
            outgoingMessages: outgoingMessages.withMutations((messages) => {
              for (const loc of outgoingAuraDrivenLocations) {
                messages.push(sampleMessage(Math.random()).replaceAll('{LOCATION}', allLocations[loc].name));
              }
            }),
          };
        });
      });
      effect(() => {
        const game = store.game();
        if (game === null) {
          return;
        }

        const { sendChatMessages, whenDeathIsImminent } = game.connectScreenState;
        if (!(sendChatMessages && whenDeathIsImminent)) {
          return;
        }

        const sampleMessage = store.sampleMessageFull().forImpendingDoom;
        if (sampleMessage === null) {
          return;
        }

        if (!store.impendingDoom()) {
          return;
        }

        patchState(store, ({ outgoingMessages }) => ({
          outgoingMessages: outgoingMessages.push(sampleMessage(Math.random())),
        }));
      });
      const reportGoMode = effect(() => {
        if (store.hasCompletedGoal()) {
          reportGoMode.destroy();
          return;
        }

        const game = store.game();
        if (game === null) {
          return;
        }

        const { sendChatMessages, forOneTimeEvents } = game.connectScreenState;
        if (!(sendChatMessages && forOneTimeEvents)) {
          return;
        }

        if (store.targetLocationReason() !== 'go-mode') {
          return;
        }

        const sampleMessage = store.sampleMessageFull().forEnterGoMode;
        if (sampleMessage === null) {
          return;
        }
        const message = sampleMessage(Math.random());
        patchState(store, ({ outgoingMessages }) => ({ outgoingMessages: outgoingMessages.push(message) }));
        reportGoMode.destroy();
      });
      let prevInterval: number | null = null;
      effect(() => {
        const game = store.game();
        if (game === null) {
          return;
        }

        const { forEnterBK, forRemindBK, forExitBK } = store.sampleMessageFull();
        if (forEnterBK === null || forRemindBK === null || forExitBK === null) {
          return;
        }

        const { sendChatMessages, whenBecomingBlocked, whenStillBlocked, whenStillBlockedIntervalMinutes, whenBecomingUnblocked } = game.connectScreenState;
        if (!sendChatMessages) {
          return;
        }

        const targetLocationReason = store.targetLocationReason();
        if (targetLocationReason === 'nowhere-useful-to-move' || (prevInterval !== null && targetLocationReason === 'startled')) {
          if (prevInterval === null) {
            if (whenBecomingBlocked) {
              patchState(store, ({ outgoingMessages }) => ({
                outgoingMessages: outgoingMessages.push(forEnterBK(Math.random())),
              }));
            }

            prevInterval = window.setInterval(() => {
              if (whenStillBlocked) {
                patchState(store, ({ outgoingMessages }) => ({
                  outgoingMessages: outgoingMessages.push(forRemindBK(Math.random())),
                }));
              }
            }, (whenStillBlockedIntervalMinutes >= 15 ? whenStillBlockedIntervalMinutes : 15) * 60000);
          }
        }
        else if (prevInterval !== null) {
          clearInterval(prevInterval);
          prevInterval = null;
          if (whenBecomingUnblocked && targetLocationReason !== 'user-requested') {
            patchState(store, ({ outgoingMessages }) => ({
              outgoingMessages: outgoingMessages.push(forExitBK(Math.random())),
            }));
          }
        }
      });
      const uwin = effect(() => {
        if (!store.allLocationsAreChecked()) {
          return;
        }

        if (store.victoryLocationYamlKey() === 'snakes_on_a_planet' && store.currentLocation() !== store.defs().moonCommaThe?.location) {
          return;
        }

        patchState(store, ({ outgoingAnimatableActions }) => ({
          outgoingAnimatableActions: outgoingAnimatableActions.push({ type: 'u-win' }),
        }));

        uwin.destroy();
      });
    },
  }),
);
