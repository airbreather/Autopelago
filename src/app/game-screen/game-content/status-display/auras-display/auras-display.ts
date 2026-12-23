import { ChangeDetectionStrategy, Component, computed, ElementRef, inject, input, viewChild } from '@angular/core';
import type { AutopelagoClientAndData } from '../../../../data/slot-data';

import { resizeText } from '../../../../utils/resize-text';
import { PerformanceInsensitiveAnimatableState } from '../performance-insensitive-animatable-state';

@Component({
  selector: 'app-auras-display',
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <details #outer class="outer" [class.enable-animations]="enableRatAnimations()" open>
      <summary #ratCountElement class="rat-count">{{ ratCountText() }}</summary>
      <div class="bulk-auras">
        <span class="bar-label">Food</span>
        <div class="bar-track">
          <div class="bar-center-notch"></div>
          <div class="bar-fill" [style.width.%]="foodFillPercentage()" [class.negative]="food() < 0"></div>
        </div>
        <span class="bar-value">{{ food() }}</span>
        <span class="bar-label">Energy</span>
        <div class="bar-track">
          <div class="bar-center-notch"></div>
          <div class="bar-fill" [style.width.%]="energyFillPercentage()" [class.negative]="energy() < 0"></div>
        </div>
        <span class="bar-value">{{ energy() }}</span>
        <span class="bar-label">Luck</span>
        <div class="bar-track">
          <div class="bar-center-notch"></div>
          <div class="bar-fill" [style.width.%]="luckFillPercentage()" [class.negative]="luck() < 0"></div>
        </div>
        <span class="bar-value">{{ luck() }}</span>
      </div>
      <div class="normative-auras">
        <div class="normative-aura">
          <span class="normative" [class.normative-aura-lit]="distraction() > 0">Distract</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="distraction() > 1">(x2)</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="distraction() > 2">(x3)</span>
        </div>
        <div class="normative-aura normative-right">
          <span class="normative" [class.normative-aura-lit]="startled() > 0">Startle</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="startled() > 1">(x2)</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="startled() > 2">(x3)</span>
        </div>
        <div class="normative-aura">
          <span class="normative" [class.normative-aura-lit]="smart()">Smart</span>
        </div>
        <div class="normative-aura normative-right">
          <span class="normative" [class.normative-aura-lit]="conspiratorial()">Conspiratorial</span>
        </div>
        <div class="normative-aura">
          <span class="normative" [class.normative-aura-lit]="stylish() > 0">Style</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="stylish() > 1">(x2)</span>
          <span class="normative normative-extra" [class.normative-aura-lit]="stylish() > 2">(x3+)</span>
        </div>
        <div class="normative-aura normative-right">
          <span class="normative" [class.normative-aura-lit]="confidence()">Confidence</span>
        </div>
      </div>
    </details>
  `,
  styles: `
    .outer {
      margin-left: 5px;
      margin-right: 5px;
      container-type: inline-size;

      &.enable-animations {
        --ap-bar-transition: width 0.3s ease;
      }
    }

    .rat-count {
      text-align: start;
      font-size: 30px;
      text-wrap: nowrap;
    }

    .bulk-auras {
      display: grid;
      grid-template-columns: auto 1fr auto;
      grid-template-rows: auto auto auto;
      gap: 5px 0;
      grid-auto-flow: row;
      grid-template-areas:
        "bar-labels bars bar-values"
        "bar-labels bars bar-values"
        "bar-labels bars bar-values";
    }

    .bar-track {
      position: relative;
      flex: 1;
      height: 20px;
      background-color: #333333;
      border: 1px solid #666666;
      border-radius: 4px;
      overflow-y: hidden;
      margin-left: 5px;
      margin-right: 5px;
    }

    .bar-center-notch {
      position: absolute;
      left: 50%;
      top: 0;
      width: 2px;
      height: 100%;
      background-color: #ffffff;
      transform: translateX(-50%);
      z-index: 2;
    }

    .bar-fill {
      position: absolute;
      top: 0;
      height: 100%;
      transition: var(--ap-bar-transition);
      z-index: 1;
    }

    .bar-fill:not(.negative) {
      left: 50%;
      background-color: #4CAF50;
    }

    .bar-fill.negative {
      right: 50%;
      background-color: #f44336;
    }

    .bar-value {
      text-align: end;
      min-width: 3ch;
    }

    .normative-auras {
      margin-top: 20px;
    }

    @container (width > 460px) {
      .normative-auras {
        display: grid;
        grid-auto-columns: 1fr;
        grid-template-columns: 1fr 1fr;
        grid-template-rows: 1fr 1fr 1fr;
        gap: 0;
      }

      .normative-right {
        text-align: end;
      }

      .normative-aura {
        display: inline-block;
      }
    }

    .normative-aura {
      white-space: nowrap;
    }

    .normative {
      margin-right: 5px;

      &:not(.normative-aura-lit) {
        color: #606060;
      }
    }

    .normative-extra {
      font-size: x-small;
    }
  `,
})
export class AurasDisplay {
  readonly game = input.required<AutopelagoClientAndData>();
  readonly enableRatAnimations = computed(() => this.game().connectScreenState.enableRatAnimations);
  readonly #animatableStateStore = inject(PerformanceInsensitiveAnimatableState);

  readonly outerElement = viewChild.required<ElementRef<HTMLElement>>('outer');
  readonly ratCountElement = viewChild.required<ElementRef<HTMLElement>>('ratCountElement');

  protected readonly ratCount = this.#animatableStateStore.ratCount;
  protected readonly ratCountText = computed(() => `RATS: ${this.ratCount().toString()}`);

  protected readonly food = this.#animatableStateStore.food;
  protected readonly energy = this.#animatableStateStore.energy;
  protected readonly luck = this.#animatableStateStore.luck;

  protected readonly distraction = this.#animatableStateStore.distraction;
  protected readonly startled = this.#animatableStateStore.startled;
  protected readonly smart = this.#animatableStateStore.smart;
  protected readonly conspiratorial = this.#animatableStateStore.conspiratorial;
  protected readonly stylish = this.#animatableStateStore.stylish;
  protected readonly confidence = this.#animatableStateStore.confidence;

  protected readonly foodFillPercentage = computed(() => {
    const value = Math.max(-20, Math.min(20, this.food()));
    return Math.abs(value / 20) * 50;
  });

  protected readonly energyFillPercentage = computed(() => {
    const value = Math.max(-20, Math.min(20, this.energy()));
    return Math.abs(value / 20) * 50;
  });

  protected readonly luckFillPercentage = computed(() => {
    const value = Math.max(-5, Math.min(5, this.luck()));
    return Math.abs(value / 5) * 50;
  });

  constructor() {
    const ratCountTextWithMarker = computed(() => `▼${this.ratCountText()}`);
    resizeText({ outer: this.outerElement, inner: this.ratCountElement, text: ratCountTextWithMarker, max: 30 });
  }
}
