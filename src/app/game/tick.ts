import { List } from 'immutable';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { purify } from 'pure-rand/utils/purify';
import type { DefiningGameState } from './defining-state';
import { enrich } from './enriched-state';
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

export function advance(store: ReturnType<typeof enrich>): DefiningGameState {
  if (store.impendingDoom) {
    // don't queue up more new animatable actions.
    return store.definingState;
  }
  if (!store.canEventuallyAdvance()) {
    return {
      ...store.definingState,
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
  const { allLocations, moonCommaThe } = store.defs();
  const result = { ...store.definingState };

  if (result.sluggishCarryover) {
    remainingActions--;
    result.sluggishCarryover = false;
  }

  if (result.foodFactor < 0) {
    remainingActions--;
    result.foodFactor++;
  }
  else if (result.foodFactor > 0) {
    remainingActions++;
    result.foodFactor--;
  }

  if (result.distractionCounter > 0) {
    // being startled takes priority over a distraction. you just saw a ghost, you're not
    // thinking about the Rubik's Cube that you got at about the same time!
    if (result.startledCounter === 0) {
      remainingActions = 0;
    }

    result.distractionCounter--;
  }

  let confirmedTarget = false;

  // positive energyFactor lets the player make up to 2x as much distance in a single round of
  // (only) movement. in the past, this was uncapped, which basically meant that the player
  // would often teleport great distances, which was against the spirit of the whole thing.
  let energyBank = remainingActions;
  while (remainingActions > 0 && store.canEventuallyAdvance()) {
    store = enrich(result);
    --remainingActions;
    if (!confirmedTarget) {
      const targetLocationEvidence = store.targetLocationEvidence();
      if (!targetLocationEvidenceEquals(result.previousTargetLocationEvidence, targetLocationEvidence)) {
        if (result.startledCounter > 0) {
          ++remainingActions;
        }

        result.previousTargetLocationEvidence = targetLocationEvidence;
        confirmedTarget = true;
        continue;
      }
    }

    let moved = false;
    const targetLocation = store.targetLocation();
    if (result.currentLocation !== targetLocation) {
      if (result.energyFactor < 0) {
        --remainingActions;
        result.energyFactor++;
      }
      else if (result.energyFactor > 0 && energyBank > 0) {
        ++remainingActions;
        --energyBank;
        result.energyFactor--;
      }

      // we're not in the right spot, so we're going to move at least a bit. playtesting
      // has shown that very long moves can be very boring (and a little too frequent). to
      // combat this, every time the player decides to move, they can advance up to three
      // whole spaces towards their target. this keeps the overall progression speed the
      // same in dense areas.
      const route = store.targetLocationRoute();
      let j = 0;
      while (route[j] !== result.currentLocation) {
        j++;
        if (j >= route.length) {
          throw new Error('route did not contain the current location!');
        }
      }
      for (let i = 0; i < 3 && result.currentLocation !== targetLocation; i++) {
        result.outgoingAnimatableActions = result.outgoingAnimatableActions.push({
          type: 'move',
          fromLocation: result.currentLocation,
          toLocation: result.currentLocation = route[++j],
        });
        moved = true;
      }
    }

    store = enrich(result);
    let currentLocationIsChecked = !!store.locationIsChecked()[result.currentLocation];
    if (result.currentLocation === moonCommaThe?.location || (!moved && result.startledCounter === 0 && !currentLocationIsChecked)) {
      let unlucky = false;
      let lucky = false;
      let stylish = false;
      let success: boolean;
      if (result.currentLocation === moonCommaThe?.location) {
        success = true;
      }
      else {
        if (result.luckFactor < 0) {
          unlucky = true;
          result.luckFactor++;
        }
        else if (result.luckFactor > 0) {
          lucky = true;
          result.luckFactor--;
        }

        if (result.styleFactor > 0 && !lucky) {
          result.styleFactor--;
          stylish = true;
        }

        success = lucky;
      }
      if (!success) {
        let d20: number;
        [d20, result.prng] = pureUniformInt(result.prng, 1, 20);
        const roll = modifyRoll({
          d20,
          ratCount: store.ratCount(),
          mercy: result.mercyFactor,
          stylish,
          unlucky,
          multi: multi++,
        });
        success = roll >= allLocations[result.currentLocation].abilityCheckDC;
        if (isFirstCheck && !success) {
          bumpMercyModifierForNextTime = true;
        }

        isFirstCheck = false;
      }

      if (success) {
        result.outgoingCheckedLocations = result.outgoingCheckedLocations.push(result.currentLocation);
        result.checkedLocations = result.checkedLocations.add(result.currentLocation);
        // only push exactly one at a time, even if we will be checking multiple locations
        // during this advance() call. the action type allows for multiple because that's
        // what happens when the server dumps a bunch on us.
        result.outgoingAnimatableActions = result.outgoingAnimatableActions.push({
          type: 'check-locations',
          locations: [result.currentLocation],
        });
        result.mercyFactor = 0;
        bumpMercyModifierForNextTime = false;
        currentLocationIsChecked = true;
      }
    }

    if (result.currentLocation === targetLocation && currentLocationIsChecked) {
      if (result.hyperFocusLocation === targetLocation) {
        result.hyperFocusLocation = null;
      }

      result.userRequestedLocations = result.userRequestedLocations.filter(l => l.location !== targetLocation);

      // this is sometimes redundant with the effect in onInit, but I think that it's
      // also required here because microtasks aren't scheduled until after we return.
      result.auraDrivenLocations = result.auraDrivenLocations.filter(l => l !== targetLocation);
    }
  }

  result.sluggishCarryover = remainingActions < 0;
  if (result.startledCounter > 0) {
    result.startledCounter--;
  }
  if (bumpMercyModifierForNextTime) {
    result.mercyFactor++;
  }

  return result;
}
