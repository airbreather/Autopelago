import { signal } from '@angular/core';
import { List } from 'immutable';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { purify } from 'pure-rand/utils/purify';
import type { DefiningGameState } from './defining-state';
import { makeFull } from './full-state';
import { targetLocationEvidenceEquals } from './target-location-evidence';

const pureUniformInt = purify(uniformInt);

interface ModifyRollOptions {
  d20: number;
  ratCount: number;
  mercy: number;
  multi: number;
  unlucky: boolean;
  stylish: boolean;
}
function modifyRoll({ d20, ratCount, mercy, multi, unlucky, stylish }: ModifyRollOptions) {
  return d20 + getPermanentRollModifier(ratCount) + mercy + (multi * -5) + (unlucky ? -5 : 0) + (stylish ? 5 : 0);
}

function getPermanentRollModifier(ratCount: number) {
  // diminishing returns
  let rolling = 0;

  // +1 for every 3 rats up to the first 12
  if (ratCount <= 12) {
    rolling += Math.floor(ratCount / 3);
    return rolling;
  }

  rolling += 4;
  ratCount -= 12;

  // beyond that, +1 for every 5 rats up to the next 15
  if (ratCount <= 15) {
    rolling += Math.floor(ratCount / 5);
    return rolling;
  }

  rolling += 3;
  ratCount -= 15;

  // beyond that, +1 for every 7 rats up to the next 14
  if (ratCount <= 14) {
    rolling += Math.floor(ratCount / 7);
    return rolling;
  }

  rolling += 2;
  ratCount -= 14;

  // everything else is +1 for every 8 rats.
  rolling += Math.floor(ratCount / 8);
  return rolling;
}

export function advance(state: DefiningGameState): DefiningGameState {
  if (state.impendingDoom) {
    // don't queue up more new animatable actions.
    return state;
  }

  const result = signal(state);
  const fullState = makeFull(result);
  if (!fullState.canEventuallyAdvance()) {
    return {
      ...state,
      foodFactor: 0,
      luckFactor: 0,
      energyFactor: 0,
      styleFactor: 0,
      distractionCounter: 0,
      startledCounter: 0,
      hasConfidence: false,
      mercyFactor: 0,
      sluggishCarryover: false,
      auraDrivenLocations: List(),
      userRequestedLocations: List(),
    };
  }

  let remainingActions = 3;
  let multi = 0;
  let isFirstCheck = true;
  let bumpMercyModifierForNextTime = false;
  const { defs: { allLocations, moonCommaThe } } = state;

  if (result().sluggishCarryover) {
    remainingActions--;
    result.update(prev => ({ ...prev, sluggishCarryover: false }));
  }

  if (result().foodFactor < 0) {
    remainingActions--;
    result.update(prev => ({ ...prev, foodFactor: prev.foodFactor + 1 }));
  }
  else if (result().foodFactor > 0) {
    remainingActions++;
    result.update(prev => ({ ...prev, foodFactor: prev.foodFactor - 1 }));
  }

  if (result().distractionCounter > 0) {
    // being startled takes priority over a distraction. you just saw a ghost, you're not
    // thinking about the Rubik's Cube that you got at about the same time!
    if (result().startledCounter === 0) {
      remainingActions = 0;
    }

    result.update(prev => ({ ...prev, distractionCounter: prev.distractionCounter - 1 }));
  }

  let confirmedTarget = false;

  // positive energyFactor lets the player make up to 2x as much distance in a single round of
  // (only) movement. in the past, this was uncapped, which basically meant that the player
  // would often teleport great distances, which was against the spirit of the whole thing.
  let energyBank = remainingActions;
  while (remainingActions > 0 && fullState.canEventuallyAdvance()) {
    --remainingActions;
    if (!confirmedTarget) {
      const targetLocationEvidence = fullState.targetLocationEvidence();
      if (!targetLocationEvidenceEquals(result().previousTargetLocationEvidence, targetLocationEvidence)) {
        if (result().startledCounter > 0) {
          ++remainingActions;
        }

        result.update(prev => ({ ...prev, previousTargetLocationEvidence: targetLocationEvidence }));
        confirmedTarget = true;
        continue;
      }
    }

    let moved = false;
    const targetLocationResult = fullState.targetLocationResult();
    if (result().currentLocation !== targetLocationResult.location) {
      if (result().energyFactor < 0) {
        --remainingActions;
        result.update(prev => ({ ...prev, energyFactor: prev.energyFactor + 1 }));
      }
      else if (result().energyFactor > 0 && energyBank > 0) {
        ++remainingActions;
        --energyBank;
        result.update(prev => ({ ...prev, energyFactor: prev.energyFactor - 1 }));
      }

      // we're not in the right spot, so we're going to move at least a bit. playtesting
      // has shown that very long moves can be very boring (and a little too frequent). to
      // combat this, every time the player decides to move, they can advance up to three
      // whole spaces towards their target. this keeps the overall progression speed the
      // same in dense areas.
      const route = targetLocationResult.path;
      let j = 0;
      while (route[j] !== result().currentLocation) {
        j++;
        if (j >= route.length) {
          throw new Error('route did not contain the current location!');
        }
      }
      for (let i = 0; i < 3 && result().currentLocation !== targetLocationResult.location; i++) {
        result.update(prev => ({
          ...prev,
          currentLocation: route[j + 1],
          outgoingAnimatableActions: prev.outgoingAnimatableActions.push({
            type: 'move',
            fromLocation: prev.currentLocation,
            toLocation: route[j + 1],
          }),
        }));
        ++j;
        moved = true;
      }
    }

    let currentLocationIsChecked = !!fullState.locationIsChecked()[result().currentLocation];
    if (result().currentLocation === moonCommaThe?.location || (!moved && result().startledCounter === 0 && !currentLocationIsChecked)) {
      let unlucky = false;
      let lucky = false;
      let stylish = false;
      let success: boolean;
      if (result().currentLocation === moonCommaThe?.location) {
        success = true;
      }
      else {
        if (result().luckFactor < 0) {
          unlucky = true;
          result.update(prev => ({ ...prev, luckFactor: prev.luckFactor + 1 }));
        }
        else if (result().luckFactor > 0) {
          lucky = true;
          result.update(prev => ({ ...prev, luckFactor: prev.luckFactor - 1 }));
        }

        if (result().styleFactor > 0 && !lucky) {
          result.update(prev => ({ ...prev, styleFactor: prev.styleFactor - 1 }));
          stylish = true;
        }

        success = lucky;
      }
      if (!success) {
        let d20 = -1;
        result.update((prev) => {
          const nxt = { ...prev };
          [d20, nxt.prng] = pureUniformInt(prev.prng, 1, 20);
          return nxt;
        });
        const roll = modifyRoll({
          d20,
          ratCount: fullState.ratCount(),
          mercy: result().mercyFactor,
          stylish,
          unlucky,
          multi: multi++,
        });
        success = roll >= allLocations[result().currentLocation].abilityCheckDC;
        if (isFirstCheck && !success) {
          bumpMercyModifierForNextTime = true;
        }

        isFirstCheck = false;
      }

      if (success) {
        result.update(prev => ({
          ...prev,
          outgoingCheckedLocations: prev.outgoingCheckedLocations.push(prev.currentLocation),
          checkedLocations: prev.checkedLocations.add(prev.currentLocation),
          // only push exactly one at a time, even if we will be checking multiple locations
          // during this advance() call. the action type allows for multiple because that's
          // what happens when the server dumps a bunch on us.
          outgoingAnimatableActions: prev.outgoingAnimatableActions.push({
            type: 'check-locations',
            locations: [prev.currentLocation],
          }),
          mercyFactor: 0,
        }));
        bumpMercyModifierForNextTime = false;
        currentLocationIsChecked = true;
      }
    }

    if (result().currentLocation === targetLocationResult.location && currentLocationIsChecked) {
      result.update(prev => ({
        ...prev,
        hyperFocusLocation: prev.hyperFocusLocation === targetLocationResult.location
          ? null
          : prev.hyperFocusLocation,
        userRequestedLocations: prev.userRequestedLocations.filter(l => l.location !== targetLocationResult.location),
        auraDrivenLocations: prev.auraDrivenLocations.filter(l => l !== targetLocationResult.location),
      }));
    }
  }

  result.update((prev) => {
    const nxt = { ...prev };
    nxt.sluggishCarryover = remainingActions < 0;
    if (nxt.startledCounter > 0) {
      nxt.startledCounter--;
    }
    if (bumpMercyModifierForNextTime) {
      nxt.mercyFactor++;
    }
    return nxt;
  });
  return result();
}
