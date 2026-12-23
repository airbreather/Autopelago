import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { AutopelagoClientAndData } from '../../../data/slot-data';
import type { enrich } from '../../../game/enriched-state';

import { AurasDisplay } from './auras-display/auras-display';
import { PlayerNameAndNavigation } from './player-name-and-navigation/player-name-and-navigation';
import { ProgressionItemStatus } from './progression-item-status/progression-item-status';

@Component({
  selector: 'app-status-display',
  imports: [
    AurasDisplay, PlayerNameAndNavigation, ProgressionItemStatus,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="outer">
      <div class="top">
        <app-player-name-and-navigation [game]="game()" />
        <div class="auras">
          <app-auras-display [game]="game()" />
        </div>
      </div>
      <hr class="divider" />
      <app-progression-item-status class="bottom" [game]="game()" [gameState]="gameState()" />
    </div>
  `,
  styles: `
    .outer {
      display: flex;
      flex-direction: column;
      height: 100%;
    }

    .top {
      flex: 0;
    }

    .auras {
      margin-top: 10px;
    }

    .divider {
      color: #666666;
      width: 100%;
      margin-top: 10px;
      margin-bottom: 10px;
    }

    .bottom {
      flex: 1;
      overflow-y: auto;
    }
  `,
})
export class StatusDisplay {
  readonly game = input.required<AutopelagoClientAndData>();
  readonly gameState = input.required<ReturnType<typeof enrich>>();
}
