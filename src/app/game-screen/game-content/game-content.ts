import { type ClientStatus, clientStatuses, type Player, type SayPacket } from '@airbreather/archipelago.js';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  effect,
  ElementRef,
  inject,
  Injector,
  input,
  linkedSignal,
  model,
  signal,
  untracked,
  viewChild,
} from '@angular/core';

import { SplitAreaComponent, SplitComponent } from 'angular-split';
import { List, Set as ImmutableSet } from 'immutable';
import { xoroshiro128plus, xoroshiro128plusFromState } from 'pure-rand/generator/xoroshiro128plus';
import type { AutopelagoUniqueItemKey } from '../../data/items';
import {
  type AutopelagoAura,
  BAKED_DEFINITIONS_BY_VICTORY_LANDMARK,
  VICTORY_LOCATION_NAME_LOOKUP,
} from '../../data/resolved-definitions';
import { type AutopelagoClientAndData, type AutopelagoStoredData, isLegacySlotData } from '../../data/slot-data';
import { enrich, normalize, storedDataEquals } from '../../game/enriched-state';
import { createInitialState } from '../../game/initial-state';
import { processMessage } from '../../game/process-message';
import { killPlayerBeginPatch, killPlayerEndPatch } from '../../game/rat-poison';
import { receiveItems } from '../../game/receive-items';
import { targetLocationEvidenceFromJSONSerializable } from '../../game/target-location-evidence';
import { advance } from '../../game/tick';
import { listsEqual, weightedArraysEqual } from '../../utils/equal-helpers';
import { createPausableTimer } from '../../utils/pausable-timer';
import { shuffle } from '../../utils/shuffle';
import { strictObjectEntries } from '../../utils/types';
import { toWeighted } from '../../utils/weighted-sampler';
import type { GameScreenState } from '../game-screen-state';
import { elementSizeSignal } from '../../utils/element-size';
import { GameTabs } from './game-tabs/game-tabs';
import { PerformanceInsensitiveAnimatableState } from './status-display/performance-insensitive-animatable-state';
import { StatusDisplay } from './status-display/status-display';

const messagesSlice = Symbol();
const ONLINE_AND_NOT_GOALED_STATUSES = new Set<ClientStatus>([clientStatuses.connected, clientStatuses.ready, clientStatuses.playing]);

@Component({
  selector: 'app-game-content',
  imports: [
    GameTabs,
    SplitAreaComponent,
    SplitComponent,
    StatusDisplay,
  ],
  providers: [
    PerformanceInsensitiveAnimatableState,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #outer class="outer">
      <as-split unit="pixel" direction="horizontal" (dragEnd)="onSplitDragEnd($event.sizes[0])"
                gutterDblClickDuration="500" (gutterDblClick)="onGutterDblClick()">
        <as-split-area class="left" [size]="leftSize()" [minSize]="minSize()" [maxSize]="maxSize()">
          <app-status-display [game]="game()" [gameState]="gameState()" />
        </as-split-area>
        <as-split-area class="right">
          <app-game-tabs [game]="game()" [gameState]="gameState()" [(gameScreenState)]="gameScreenState" [(running)]="running" [setOrClearHyperFocus]="setOrClearHyperFocus" [clearOutgoingAnimatableActions]="clearOutgoingAnimatableActions" [killPlayerBegin]="killPlayerBegin" [killPlayerEnd]="killPlayerEnd" />
        </as-split-area>
      </as-split>
    </div>
  `,
  styles: `
    .outer {
      width: 100%;
      height: 100%;
    }
  `,
})
export class GameContent {
  readonly game = input.required<AutopelagoClientAndData>();
  readonly #rawGameState = signal(createInitialState());
  protected readonly gameState = computed(() => enrich(normalize(this.#rawGameState())));
  readonly #storedData = computed(() => this.gameState().asStoredData(), { equal: storedDataEquals });
  protected readonly outerRef = viewChild.required<ElementRef<HTMLDivElement>>('outer');
  protected readonly setOrClearHyperFocus = this.#setOrClearHyperFocus.bind(this);
  protected readonly clearOutgoingAnimatableActions = this.#clearOutgoingAnimatableActions.bind(this);
  protected readonly killPlayerBegin = this.#killPlayerBegin.bind(this);
  protected readonly killPlayerEnd = this.#killPlayerEnd.bind(this);

  readonly gameScreenState = model.required<GameScreenState>();
  readonly #rawLeftSize = linkedSignal(
    () => this.gameScreenState().leftSize,
    { set: (leftSize) => { this.gameScreenState.update(prev => ({ ...prev, leftSize })); } },
  );

  readonly #size = elementSizeSignal(this.outerRef);
  readonly #width = computed(() => this.#size().scrollWidth);

  protected readonly minSize = computed(() => {
    const width = this.#width();
    if (!width) {
      return 100;
    }

    return Math.min(100, width - 40);
  });

  protected readonly maxSize = computed(() => {
    const width = this.#width();
    if (!width) {
      return Number.MAX_SAFE_INTEGER;
    }

    return width - 40;
  });

  protected readonly leftSize = computed(() => {
    let val = this.#rawLeftSize();
    if (!val) {
      const width = this.#width();
      if (width) {
        val = width * 0.2;
      }
      else {
        val = this.minSize();
      }
    }

    return Math.min(Math.max(val, this.minSize()), this.maxSize());
  });

  protected readonly running = signal(true);
  constructor() {
    const initEffect = effect(() => {
      const { client, pkg, slotData, storedData, locationIsProgression, locationIsTrap } = this.game();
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
              this.#rawGameState.update(prev => ({
                ...prev,
                outgoingAnimatableActions: prev.outgoingAnimatableActions.push({ type: 'death', cause: 'death-link' }),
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
      const prngState = storedData.prngState ?? xoroshiro128plus(Date.now() ^ (Math.random() * 0x100000000)).getState();
      this.#rawGameState.set(receiveItems(enrich({
        ...storedData,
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
        outgoingCheckedLocations: List(),
        outgoingMessages: List(),
        outgoingAuraDrivenLocations: List(),
        impendingDoom: false,
        outgoingDeathCause: storedData.impendingDoom
          ? '{PLAYER_ALIAS} tried to cheat death.'
          : null,
        prng: xoroshiro128plusFromState(prngState),
      }), client.items.received.map(i => i.id)));

      client.items.on('itemsReceived', (items) => {
        this.#rawGameState.update(prev => receiveItems(enrich(prev), items.map(i => i.id)));
      });

      client.room.on('locationsChecked', (locations) => {
        this.#rawGameState.update((prev) => {
          let { checkedLocations, outgoingAnimatableActions } = prev;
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
            ...prev,
            checkedLocations,
            outgoingAnimatableActions,
          };
        });
      });
      initEffect.destroy();
    });
    const injector = inject(Injector);
    const runTimerEffect = effect(() => {
      const { connectScreenState: { minTimeSeconds, maxTimeSeconds } } = this.game();
      const minTimeMilliseconds = minTimeSeconds * 1000;
      const maxTimeMilliseconds = maxTimeSeconds * 1000;
      const range = maxTimeMilliseconds - minTimeMilliseconds;
      const timer = createPausableTimer({ getNextDuration:
        () => minTimeMilliseconds + Math.floor(Math.random() * range),
      });
      timer.registerCallback(() => {
        this.#rawGameState.set(advance(this.gameState()));
      });
      queueMicrotask(() => effect(() => {
        if (this.running()) {
          if (!timer.running) {
            timer.resume();
          }
        }
        else {
          if (timer.running) {
            timer.pause();
          }
        }
      }, { injector }));
      runTimerEffect.destroy();
    });
    effect(() => {
      this.#sendUpdates();
    });
    const $defs = computed(() => this.gameState().defs());
    const $victoryLocationYamlKey = computed(() => this.gameState().victoryLocationYamlKey);
    const $currentLocation = computed(() => this.gameState().currentLocation);
    const $outgoingCheckedLocations = computed(() => this.gameState().outgoingCheckedLocations);
    const $outgoingMessages = computed(() => this.gameState().outgoingMessages, { equal: listsEqual });
    const $outgoingDeathCause = computed(() => this.gameState().outgoingDeathCause);
    const $outgoingAuraDrivenLocations = computed(() => this.gameState().outgoingAuraDrivenLocations);
    const $sampleMessage = computed(() => this.gameState().sampleMessage());
    const $messagesForChangedTarget = computed(() => this.gameState().messagesForChangedTarget, { equal: weightedArraysEqual });
    const $messagesForEnterGoMode = computed(() => this.gameState().messagesForEnterGoMode, { equal: weightedArraysEqual });
    const $messagesForEnterBK = computed(() => this.gameState().messagesForEnterBK, { equal: weightedArraysEqual });
    const $messagesForRemindBK = computed(() => this.gameState().messagesForRemindBK, { equal: weightedArraysEqual });
    const $messagesForExitBK = computed(() => this.gameState().messagesForExitBK, { equal: weightedArraysEqual });
    const $messagesForCompletedGoal = computed(() => this.gameState().messagesForCompletedGoal, { equal: weightedArraysEqual });
    const $messagesForImpendingDoom = computed(() => this.gameState().messagesForImpendingDoom, { equal: weightedArraysEqual });
    const $hasCompletedGoal = computed(() => this.gameState().hasCompletedGoal());
    const $canEventuallyAdvance = computed(() => this.gameState().canEventuallyAdvance());
    const $allLocationsAreChecked = computed(() => this.gameState().allLocationsAreChecked());
    const $sendDeathLink = computed(() => this.gameState().sendDeathLink);
    const $impendingDoom = computed(() => this.gameState().impendingDoom);
    const $targetLocationReason = computed(() => this.gameState().targetLocationReason());
    const bestEffortRandomPlayers = computed(() => {
      const game = this.game();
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
    const sampleMessageFull = computed(() => {
      const sampleMessage = $sampleMessage();
      return {
        forChangedTarget: _wrapMessageTemplate(sampleMessage.forChangedTarget),
        forEnterGoMode: _wrapMessageTemplate(sampleMessage.forEnterGoMode),
        forEnterBK: _wrapMessageTemplate(sampleMessage.forEnterBK),
        forRemindBK: _wrapMessageTemplate(sampleMessage.forRemindBK),
        forExitBK: _wrapMessageTemplate(sampleMessage.forExitBK),
        forCompletedGoal: _wrapMessageTemplate(sampleMessage.forCompletedGoal),
        forImpendingDoom: _wrapMessageTemplate(sampleMessage.forImpendingDoom),
        [messagesSlice]: {
          messagesForChangedTarget: $messagesForChangedTarget(),
          messagesForEnterGoMode: $messagesForEnterGoMode(),
          messagesForEnterBK: $messagesForEnterBK(),
          messagesForRemindBK: $messagesForRemindBK(),
          messagesForExitBK: $messagesForExitBK(),
          messagesForCompletedGoal: $messagesForCompletedGoal(),
          messagesForImpendingDoom: $messagesForImpendingDoom(),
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
    });
    effect(() => {
      const game = this.game();
      const defs = $defs();
      const outgoingCheckedLocations = $outgoingCheckedLocations().filter(l => l !== defs.moonCommaThe?.location);
      if (outgoingCheckedLocations.size > 0) {
        const locationNameLookup = game.pkg.locationTable;
        game.client.check(...outgoingCheckedLocations.map(l => locationNameLookup[defs.allLocations[l].name]));
        this.#rawGameState.update(prev => ({ ...prev, outgoingCheckedLocations: prev.outgoingCheckedLocations.clear() }));
      }
    });

    const goalEffect = effect(() => {
      const game = this.game();
      const sampleMessage = sampleMessageFull().forCompletedGoal;
      if (sampleMessage === null) {
        return;
      }

      if (!$hasCompletedGoal()) {
        return;
      }

      game.client.goal();
      const { sendChatMessages, forOneTimeEvents } = game.connectScreenState;
      if (sendChatMessages && forOneTimeEvents) {
        this.#rawGameState.update(prev => ({
          ...prev,
          outgoingMessages: prev.outgoingMessages.push(sampleMessage(Math.random())),
        }));
      }

      goalEffect.destroy();
    });

    const $processedMessageCount = signal(0);
    effect(() => {
      const game = this.game();
      const client = game.client;
      const players = client.players;
      const newMessages = game.messageLog().skip($processedMessageCount());
      if (newMessages.size === 0) {
        return;
      }
      let rawGameState = this.#rawGameState();
      for (const message of newMessages) {
        rawGameState = processMessage(enrich(rawGameState), message, players);
      }
      this.#rawGameState.set(rawGameState);
      $processedMessageCount.update(n => n + newMessages.size);
    });

    effect(() => {
      const { client } = this.game();
      const outgoingMessages = $outgoingMessages();
      if (outgoingMessages.size === 0) {
        return;
      }

      client.socket.send(...outgoingMessages.map(msg => ({
        cmd: 'Say',
        text: msg,
      } satisfies SayPacket)));
      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingMessages: prev.outgoingMessages.clear(),
      }));
    });

    effect(() => {
      const outgoingDeathCause = $outgoingDeathCause();
      if (outgoingDeathCause === null) {
        return;
      }

      if ($sendDeathLink()) {
        const { client } = this.game();
        client.deathLink.sendDeathLink(client.players.self.alias, outgoingDeathCause.replaceAll(/\{PLAYER_ALIAS}/g, client.players.self.alias));
      }
      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingDeathCause: null,
      }));
    });

    effect(() => {
      const { connectScreenState: { sendChatMessages, whenTargetChanges } } = this.game();
      const { allLocations } = $defs();
      const sampleMessage = sampleMessageFull().forChangedTarget;
      if (sampleMessage === null) {
        return;
      }

      const outgoingAuraDrivenLocations = $outgoingAuraDrivenLocations();
      if (outgoingAuraDrivenLocations.size === 0 || !$canEventuallyAdvance()) {
        return;
      }

      if (!(sendChatMessages && whenTargetChanges)) {
        return;
      }

      const outgoingMessages = $outgoingMessages();
      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingAuraDrivenLocations: outgoingAuraDrivenLocations.clear(),
        outgoingMessages: outgoingMessages.withMutations((messages) => {
          for (const loc of outgoingAuraDrivenLocations) {
            messages.push(sampleMessage(Math.random()).replaceAll('{LOCATION}', allLocations[loc].name));
          }
        }),
      }));
    });
    effect(() => {
      const { connectScreenState: { sendChatMessages, whenDeathIsImminent } } = this.game();
      if (!(sendChatMessages && whenDeathIsImminent)) {
        return;
      }

      const sampleMessage = sampleMessageFull().forImpendingDoom;
      if (sampleMessage === null) {
        return;
      }

      if (!$impendingDoom()) {
        return;
      }

      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingMessages: prev.outgoingMessages.push(sampleMessage(Math.random())),
      }));
    });
    const reportGoMode = effect(() => {
      if ($hasCompletedGoal()) {
        reportGoMode.destroy();
        return;
      }

      const { connectScreenState: { sendChatMessages, forOneTimeEvents } } = this.game();
      if (!(sendChatMessages && forOneTimeEvents)) {
        return;
      }

      if ($targetLocationReason() !== 'go-mode') {
        return;
      }

      const sampleMessage = sampleMessageFull().forEnterGoMode;
      if (sampleMessage === null) {
        return;
      }
      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingMessages: prev.outgoingMessages.push(sampleMessage(Math.random())),
      }));
      reportGoMode.destroy();
    });
    let prevInterval: number | null = null;
    effect(() => {
      const { forEnterBK, forRemindBK, forExitBK } = sampleMessageFull();
      if (forEnterBK === null || forRemindBK === null || forExitBK === null) {
        return;
      }

      const { connectScreenState: { sendChatMessages, whenBecomingBlocked, whenStillBlocked, whenStillBlockedIntervalMinutes, whenBecomingUnblocked } } = this.game();
      if (!sendChatMessages) {
        return;
      }

      const targetLocationReason = $targetLocationReason();
      if (targetLocationReason === 'nowhere-useful-to-move' || (prevInterval !== null && targetLocationReason === 'startled')) {
        if (prevInterval === null) {
          if (whenBecomingBlocked) {
            this.#rawGameState.update(prev => ({
              ...prev,
              outgoingMessages: prev.outgoingMessages.push(forEnterBK(Math.random())),
            }));
          }

          prevInterval = window.setInterval(() => {
            if (whenStillBlocked) {
              this.#rawGameState.update(prev => ({
                ...prev,
                outgoingMessages: prev.outgoingMessages.push(forRemindBK(Math.random())),
              }));
            }
          }, (whenStillBlockedIntervalMinutes >= 15 ? whenStillBlockedIntervalMinutes : 15) * 60000);
        }
      }
      else if (prevInterval !== null) {
        clearInterval(prevInterval);
        prevInterval = null;
        if (whenBecomingUnblocked && targetLocationReason !== 'user-requested') {
          this.#rawGameState.update(prev => ({
            ...prev,
            outgoingMessages: prev.outgoingMessages.push(forExitBK(Math.random())),
          }));
        }
      }
    });
    const uwin = effect(() => {
      if (!$allLocationsAreChecked()) {
        return;
      }

      if ($victoryLocationYamlKey() === 'snakes_on_a_planet' && $currentLocation() !== $defs().moonCommaThe?.location) {
        return;
      }

      this.#rawGameState.update(prev => ({
        ...prev,
        outgoingAnimatableActions: prev.outgoingAnimatableActions.push({ type: 'u-win' }),
      }));

      uwin.destroy();
    });
  }

  #setOrClearHyperFocus(hyperFocusLocation: number) {
    this.#rawGameState.update(prev => ({ ...prev, hyperFocusLocation }));
  }

  #clearOutgoingAnimatableActions() {
    if (untracked(this.#rawGameState).outgoingAnimatableActions.size > 0) {
      this.#rawGameState.update(prev => ({ ...prev, outgoingAnimatableActions: List() }));
    }
  }

  #killPlayerBegin() {
    this.#rawGameState.update(prev => ({ ...prev, ...killPlayerBeginPatch(enrich(prev)) }));
  }

  #killPlayerEnd(cause: string | null) {
    this.#rawGameState.update(prev => ({ ...prev, ...killPlayerEndPatch(cause) }));
  }

  protected onSplitDragEnd(leftSize: number | '*') {
    if (leftSize !== '*') {
      this.#rawLeftSize.set(leftSize);
    }
  }

  protected onGutterDblClick() {
    const width = this.#width();
    if (width) {
      this.#rawLeftSize.set(width * 0.2);
    }
  }

  #prevSendUpdates: Promise<void> | null = null;

  #sendUpdates() {
    const { client, storedDataKey } = this.game();
    const newStoredData = this.#storedData();
    const prevSendUpdates = this.#prevSendUpdates;
    if (!prevSendUpdates) {
      // the first time through, the value (by definition) hasn't changed from the initial state, so
      // there's no need to send this redundant update.
      this.#prevSendUpdates = Promise.resolve();
      return;
    }

    const mySendUpdates = this.#prevSendUpdates = prevSendUpdates.then(async () => {
      if (this.#prevSendUpdates !== mySendUpdates) {
        // another update was queued while we were waiting for this one to finish. this means that
        // there's a newer promise (a)waiting on us, so we can just return.
        return;
      }

      await client.storage
        .prepare<AutopelagoStoredData | null>(storedDataKey, null)
        .replace(newStoredData)
        .commit(true);
    });
  }
}
