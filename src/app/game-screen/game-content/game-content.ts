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
  viewChild,
} from '@angular/core';

import { SplitAreaComponent, SplitComponent } from 'angular-split';
import type { AutopelagoClientAndData, AutopelagoStoredData } from '../../data/slot-data';
import { createPausableTimer } from '../../utils/pausable-timer';
import type { GameScreenState } from '../game-screen-state';
import { GameStore } from '../../store/autopelago-store';
import { elementSizeSignal } from '../../utils/element-size';
import { GameTabs } from './game-tabs/game-tabs';
import { PerformanceInsensitiveAnimatableState } from './status-display/performance-insensitive-animatable-state';
import { StatusDisplay } from './status-display/status-display';

@Component({
  selector: 'app-game-content',
  imports: [
    GameTabs,
    SplitAreaComponent,
    SplitComponent,
    StatusDisplay,
  ],
  providers: [
    GameStore,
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
  readonly #gameStore = inject(GameStore);
  readonly game = input.required<AutopelagoClientAndData>();
  protected readonly gameState = this.#gameStore.enrichedGameState;
  protected readonly setOrClearHyperFocus = this.#gameStore.setOrClearHyperFocus;
  protected readonly clearOutgoingAnimatableActions = this.#gameStore.clearOutgoingAnimatableActions;
  protected readonly killPlayerBegin = this.#gameStore.killPlayerBegin;
  protected readonly killPlayerEnd = this.#gameStore.killPlayerEnd;
  protected readonly outerRef = viewChild.required<ElementRef<HTMLDivElement>>('outer');

  readonly gameScreenState = model.required<GameScreenState>();
  private readonly rawLeftSize = linkedSignal(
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
    let val = this.rawLeftSize();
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
      this.#gameStore.init(this.game());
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
      timer.registerCallback(this.#gameStore.advance);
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
  }

  protected onSplitDragEnd(leftSize: number | '*') {
    if (leftSize !== '*') {
      this.rawLeftSize.set(leftSize);
    }
  }

  protected onGutterDblClick() {
    const width = this.#width();
    if (width) {
      this.rawLeftSize.set(width * 0.2);
    }
  }

  #prevSendUpdates: Promise<void> | null = null;

  #sendUpdates() {
    const { client, storedDataKey } = this.game();
    const newStoredData = this.#gameStore.asStoredData();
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
