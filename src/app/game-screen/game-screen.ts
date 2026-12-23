import { LoginError } from '@airbreather/archipelago.js';
import {
  ChangeDetectionStrategy,
  Component,
  computed,
  DestroyRef,
  effect,
  inject,
  input,
  linkedSignal,
  resource,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { type ActiveToast, ToastrService } from '@openng/ngx-toastr';

import { toastError } from '../app-error-handler';
import { initializeClient } from '../archipelago-client';
import {
  type ConnectScreenState,
  QUERY_PARAM_NAME_MAP,
  queryParamsFromConnectScreenState,
} from '../connect-screen/connect-screen-state';
import { GameStore } from '../store/autopelago-store';
import { GameContent } from './game-content/game-content';
import { loadFromStorage, saveToStorage } from './game-screen-state';

@Component({
  selector: 'app-game-screen',
  imports: [
    GameContent,
    RouterLink,
  ],
  providers: [
    GameStore,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div #outer class="outer">
      @if (gameOrNullIfLoading(); as loadedGame) {
        <app-game-content [game]="loadedGame" [(gameScreenState)]="gameScreenState"/>
      } @else {
        <div class="not-connected">
          <h1>{{ notConnectedMessage() }}</h1>
          <button
            class="return-button"
            routerLink="/"
            [queryParams]="queryParamsFromConnectScreenState()"
          >Back to Main Menu</button>
        </div>
      }
    </div>
  `,
  styles: `
    .outer {
      width: 100vw;
      height: 100vh;
    }

    .not-connected {
      width: 100%;
      height: 100%;
      display: flex;
      flex-direction: column;
      justify-content: center;
      align-items: center;
    }
  `,
})
export class GameScreen {
  readonly #gameStore = inject(GameStore);
  readonly #destroyRef = inject(DestroyRef);
  readonly #toast = inject(ToastrService);
  #activeToast: ActiveToast<unknown> | null = null;
  readonly #shouldAbortReconnection = signal(false);
  readonly connectScreenState = input.required<ConnectScreenState>();
  readonly gameScreenState = linkedSignal(
    loadFromStorage,
    {
      set: (value, rawSet) => {
        rawSet(value);
        saveToStorage(value);
      },
    },
  );

  protected readonly notConnectedMessage = signal('Connecting...');

  protected readonly queryParamsFromConnectScreenState = computed(() =>
    queryParamsFromConnectScreenState(this.connectScreenState()));

  protected readonly game = resource({
    params: () => ({
      connectScreenState: this.connectScreenState(),
      destroyRef: this.#destroyRef,
    }),
    loader: async ({ params }) => {
      try {
        const result = await initializeClient(params);
        if (this.#activeToast !== null) {
          this.#toast.remove(this.#activeToast.toastId);
          this.#activeToast = null;
        }

        return result;
      }
      catch (err: unknown) {
        if (this.#activeToast !== null) {
          this.#toast.remove(this.#activeToast.toastId);
        }

        console.error('Error connecting when trying to connect:', err);
        this.#activeToast = toastError(this.#toast, err, { easeTime: 0 });
        if (err instanceof LoginError) {
          this.#shouldAbortReconnection.set(true);
          this.notConnectedMessage.set('Connection failed.');
        }
        else {
          this.#shouldAbortReconnection.set(false);
        }
        return undefined;
      }
    },
  });

  protected readonly gameOrNullIfLoading = computed(() => {
    if (this.game.isLoading()) {
      return null;
    }

    return this.game.value() ?? null;
  });

  constructor() {
    const router = inject(Router);
    const route = inject(ActivatedRoute);
    if (route.snapshot.queryParamMap.has(QUERY_PARAM_NAME_MAP.password)) {
      effect(() => {
        // we got what we needed from our input. mask the password in query params.
        const connectScreenState = this.connectScreenState();
        if (connectScreenState.password) {
          void router.navigate([], {
            relativeTo: route,
            replaceUrl: true,
            queryParamsHandling: 'replace',
            queryParams: queryParamsFromConnectScreenState(connectScreenState),
          });
        }
      });
    }

    const MAX_RETRY_ATTEMPTS = 20;
    let remainingRetryAttempts = MAX_RETRY_ATTEMPTS;
    let nextTimeoutDuration = 500;
    let prevTimeout = NaN;
    this.#destroyRef.onDestroy(() => {
      if (this.#activeToast !== null) {
        this.#toast.remove(this.#activeToast.toastId);
        this.#activeToast = null;
      }
      this.#toast.clear();
      this.game.destroy();
      if (!Number.isNaN(prevTimeout)) {
        clearTimeout(prevTimeout);
        remainingRetryAttempts = MAX_RETRY_ATTEMPTS;
        this.#shouldAbortReconnection.set(false);
        prevTimeout = NaN;
        nextTimeoutDuration = 500;
      }
    });
    effect(() => {
      if (this.game.isLoading()) {
        return;
      }

      if (this.game.value()) {
        if (!Number.isNaN(prevTimeout)) {
          clearTimeout(prevTimeout);
          remainingRetryAttempts = MAX_RETRY_ATTEMPTS;
          this.#shouldAbortReconnection.set(false);
          prevTimeout = NaN;
          nextTimeoutDuration = 500;
        }
        return;
      }

      if (this.#shouldAbortReconnection() || remainingRetryAttempts-- <= 0) {
        this.notConnectedMessage.set('Connection failed.');
        return;
      }
      prevTimeout = window.setTimeout(() => this.game.reload(), nextTimeoutDuration);
      nextTimeoutDuration = Math.min(nextTimeoutDuration * 2, 300000);
    });
    effect(() => {
      const game = this.game.value();
      if (!game) {
        return;
      }

      if (this.#shouldAbortReconnection()) {
        this.notConnectedMessage.set('Connection failed.');
        return;
      }

      this.notConnectedMessage.set('Disconnected! Trying to reconnect...');
      const { client } = game;
      client.socket.on('disconnected', () => {
        this.#gameStore.deinit();
        this.game.value.set(undefined);
        this.game.reload();
      });
    });
  }
}
