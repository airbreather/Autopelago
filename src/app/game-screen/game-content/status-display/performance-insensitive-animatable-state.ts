import { Injectable, signal } from '@angular/core';
import type { AutopelagoUniqueItemKey } from '../../../data/items';
import type { FullStateSignals } from '../../../game/full-state';

@Injectable()
export class PerformanceInsensitiveAnimatableState {
  readonly ratCount = signal(0);
  readonly food = signal(0);
  readonly energy = signal(0);
  readonly luck = signal(0);

  readonly distraction = signal(0);
  readonly startled = signal(0);
  readonly smart = signal(false);
  readonly conspiratorial = signal(false);
  readonly stylish = signal(0);
  readonly confidence = signal(false);

  readonly receivedUniqueItems = signal<ReadonlySet<AutopelagoUniqueItemKey>>(new Set());
  readonly allLocationsAreChecked = signal(false);
  readonly hasCompletedGoal = signal(false);

  readonly apparentCurrentLocation = signal(0);
  readonly targetLocation = signal(0);
  readonly targetLocationRoute = signal<readonly number[]>([]);

  getSnapshot(state: FullStateSignals) {
    return {
      ratCount: state.ratCount(),
      food: state.foodFactor(),
      energy: state.energyFactor(),
      luck: state.luckFactor(),
      distraction: state.distractionCounter(),
      startled: state.startledCounter(),
      smart: state.targetLocationChosenBecauseSmart(),
      conspiratorial: state.targetLocationChosenBecauseConspiratorial(),
      stylish: state.styleFactor(),
      confidence: state.hasConfidence(),
      outgoingAnimatableActions: state.outgoingAnimatableActions(),
      receivedUniqueItems: state.receivedUniqueItems(),
      regionIsLandmarkWithRequirementSatisfied: state.regionLocks().regionIsLandmarkWithRequirementSatisfied,
      allLocationsAreChecked: state.allLocationsAreChecked(),
      hasCompletedGoal: state.hasCompletedGoal(),
      targetLocation: state.targetLocationResult().location,
      targetLocationRoute: state.targetLocationResult().path,
    };
  }

  applySnapshot(snapshot: ReturnType<this['getSnapshot']>) {
    const { ratCount, food, energy, luck, distraction, startled, smart, conspiratorial, stylish, confidence, receivedUniqueItems, allLocationsAreChecked, hasCompletedGoal, targetLocation, targetLocationRoute } = snapshot;
    this.ratCount.set(ratCount);
    this.food.set(food);
    this.energy.set(energy);
    this.luck.set(luck);
    this.distraction.set(distraction);
    this.startled.set(startled);
    this.smart.set(smart);
    this.conspiratorial.set(conspiratorial);
    this.stylish.set(stylish);
    this.confidence.set(confidence);
    this.receivedUniqueItems.set(receivedUniqueItems);
    this.allLocationsAreChecked.set(allLocationsAreChecked);
    this.hasCompletedGoal.set(hasCompletedGoal);
    this.targetLocation.set(targetLocation);
    this.targetLocationRoute.set(targetLocationRoute);
  }
}
