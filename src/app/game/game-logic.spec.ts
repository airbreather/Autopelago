// noinspection DuplicatedCode

import BitArray from '@bitarray/typedarray';
import { List, Range, Set as ImmutableSet } from 'immutable';
import { uniformInt } from 'pure-rand/distribution/uniformInt';
import { xoroshiro128plus, xoroshiro128plusFromState } from 'pure-rand/generator/xoroshiro128plus';
import type { RandomGenerator } from 'pure-rand/types/RandomGenerator';
import { purify } from 'pure-rand/utils/purify';
import { describe, expect, test } from 'vitest';
import type { AutopelagoUniqueItemKey } from '../data/items';
import {
  type AutopelagoAura,
  BAKED_DEFINITIONS_BY_VICTORY_LANDMARK,
  BAKED_DEFINITIONS_FULL,
  getLocs,
  type VictoryLocationYamlKey,
} from '../data/resolved-definitions';
import { stricterObjectFromEntries, strictObjectEntries } from '../utils/types';
import type { DefiningGameState } from './defining-state';
import { type FullState, makeFull } from './full-state';
import { setOrClearHyperFocusLocationPatch as $setOrClearHyperFocusLocation } from './hyper-focus-location';
import { createInitialState } from './initial-state';
import { receiveItemsPatch as $receiveItems } from './receive-items';
import { advance as $advance } from './tick';
import { addUserRequestedLocation as $addUserRequestedLocation } from './user-location-requests';

const pureUniformInt = purify(uniformInt);

const ALL_AURAS = ['well_fed', 'upset_tummy', 'lucky', 'unlucky', 'energized', 'sluggish', 'distracted', 'stylish', 'startled', 'smart', 'conspiratorial', 'confident', 'poison'] as const;
const networkIdLookup = stricterObjectFromEntries([
  ...BAKED_DEFINITIONS_FULL.uniqueItemsByYamlKey.keys(),
  ...ALL_AURAS,
].map((yamlKey, networkId) => [yamlKey, networkId])) satisfies Record<AutopelagoAura | AutopelagoUniqueItemKey, number>;

describe('self', () => {
  test.each(strictObjectEntries(prngs))('rolls for %s continue to match what they used to', (_name, { rolls, prng }) => {
    prng = prng.clone();
    for (const roll of rolls) {
      expect(uniformInt(prng, 1, 20)).toStrictEqual(roll);
    }
  });
});

describe('game-logic', () => {
  test('first attempts should make sense', () => {
    const { startLocation, allLocations } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet;
    let state = getTestStateWith({
      ...initialGameStateFor('snakes_on_a_planet'),
      prng: prngs._8_13_18_9_13.prng,
    });

    // we're on the first location. we should fail three times and then yield.
    const expectedPrng = prngs._8_13_18_9_13.prng.clone();
    uniformInt(expectedPrng, 1, 20);
    uniformInt(expectedPrng, 1, 20);
    uniformInt(expectedPrng, 1, 20);

    state = advance(state);

    expect(state.checkedLocations).toStrictEqual(ImmutableSet());
    expect(state.mercyFactor).toStrictEqual(1);
    expect(state.prng.getState()).toStrictEqual(expectedPrng.getState());

    // the next attempt should succeed despite rolling the same as the previous step because the
    // cumulative penalty has worn off and the mercy modifier adds +1.
    uniformInt(expectedPrng, 1, 20);
    uniformInt(expectedPrng, 1, 20);

    state = advance(state);

    const secondLocation = allLocations[startLocation].connected.forward[0];
    expect([...state.checkedLocations]).toStrictEqual([startLocation]);
    expect(state.targetLocationResult.location).toStrictEqual(secondLocation);

    // because they succeeded on their first attempt, they have just enough actions to reach and
    // then make a feeble attempt at the next location on the route
    expect(state.currentLocation).toStrictEqual(secondLocation);
    expect([...state.checkedLocations]).toStrictEqual([startLocation]);
    expect(state.prng.getState()).toStrictEqual(expectedPrng.getState());

    // they made a successful check this round, so mercy factor shouldn't have been incremented!
    expect(state.mercyFactor).toStrictEqual(0);
  });

  test.for([0, 1, 2, 3, 4, 5, 6])('should only try basketball with at least five rats: %d', (ratCount) => {
    const {
      allRegions,
      allLocations,
      locationNameLookup,
    } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet;
    const { pack_rat } = networkIdLookup;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const immediatelyBeforeBasketball = allLocations[basketball].connected.backward[0];
    const beforeBasketball = allRegions[allLocations[basketball].regionLocationKey[0]].connected.backward[0];

    let state = getTestStateWith({
      ...initialGameStateFor('snakes_on_a_planet'),
      checkedLocations: ImmutableSet(getLocs(allRegions[beforeBasketball])),
      receivedItemNetworkIds: List(Array<number>(ratCount).fill(pack_rat)),
      currentLocation: immediatelyBeforeBasketball,
      prng: prngs.lucky.prng,
    });
    state = advance(state);
    expect(state.checkedLocations.has(basketball)).toEqual(ratCount >= 5);
  });
  // note: very early versions of the game used to go towards whichever of the two landmarks was
  // unblocked, but that turned out to be overkill. the separate tests remained, but their asserts
  // were changed to always just accept either direction.
  test.for(['Angry Turtles', 'Prawn Stars'])('should head further after completing Basketball (unblock %s first)', (unblockFirst) => {
    const {
      allRegions,
      allLocations,
      locationNameLookup,
    } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet;
    const { pack_rat, pizza_rat, premium_can_of_prawn_food } = networkIdLookup;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;
    const angryTurtles = locationNameLookup.get('Angry Turtles') ?? NaN;
    const beforeBasketball = allRegions[allLocations[basketball].regionLocationKey[0]].connected.backward[0];
    const beforePrawnStars = allRegions[allLocations[prawnStars].regionLocationKey[0]].connected.backward[0];
    const beforeAngryTurtles = allRegions[allLocations[angryTurtles].regionLocationKey[0]].connected.backward[0];

    let state = getTestStateWith({
      ...initialGameStateFor('snakes_on_a_planet'),
      checkedLocations: ImmutableSet(getLocs(allRegions[beforeBasketball])),
      receivedItemNetworkIds: List(Array<number>(5).fill(pack_rat)).push(unblockFirst === 'Angry Turtles' ? pizza_rat : premium_can_of_prawn_food),
      currentLocation: basketball,
      prng: prngs.lucky.prng,
    });
    state = advance(state);

    // because we roll so well, we can actually use our three actions to complete two checks:
    // basketball, then move, then complete that first location that we moved to.
    expect(allLocations[state.currentLocation].regionLocationKey).toBeOneOf([[beforePrawnStars, 0], [beforeAngryTurtles, 0]]);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey).toBeOneOf([[beforePrawnStars, 1], [beforeAngryTurtles, 1]]);
  });
  test.for(['captured_goldfish', 'secret_cache', 'snakes_on_a_planet'] as const)('game should be winnable (%s)', (victoryLocationYamlKey) => {
    const { allLocations } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK[victoryLocationYamlKey];
    let state = getTestStateWith(initialGameStateFor(victoryLocationYamlKey));
    let advancesSoFar = 0;
    const newReceivedItems: number[] = [];
    for (;;) {
      // always roll high. these are the slowest tests by far, and with all the other tests we have
      // for specific ranges and mercy factor, there's really no benefit to being "realistic" here.
      state.prng = prngs.lucky.prng;
      state = advance(state);

      // experimentally, this never exceeds 600 with these seeds.
      expect(++advancesSoFar).toBeLessThan(2000);

      const outgoingCheckedLocations = state.outgoingCheckedLocations;
      if (outgoingCheckedLocations.size === 0) {
        continue;
      }

      if (state.checkedLocations.size === allLocations.length) {
        break;
      }

      for (const newCheckedLocation of outgoingCheckedLocations) {
        const location = allLocations[newCheckedLocation];
        if (location.unrandomizedProgressionItemYamlKey !== null) {
          newReceivedItems.push(networkIdLookup[location.unrandomizedProgressionItemYamlKey]);
        }
      }

      if (newReceivedItems.length > 0) {
        state = receiveItems(state, newReceivedItems);
        newReceivedItems.length = 0;
      }

      state.outgoingCheckedLocations = outgoingCheckedLocations.clear();
    }
  });

  test.for([1, 2, 3])('lucky aura should force success: %d instances', (effectCount) => {
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
    });
    state = receiveItems(state, Range(0, effectCount).map(() => networkIdLookup.lucky));
    for (let i = 0; i < 3; i++) {
      // lucky should force it, so all rolls should be low
      state.prng = prngs.unlucky.prng;
      state = advance(state);
    }

    expect(state.checkedLocations.size).toStrictEqual(effectCount);
  });

  test('unlucky aura should reduce modifier', () => {
    const { allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs._13_18_20_12_13.prng,
    });
    state = receiveItems(state, Range(0, 4).map(() => networkIdLookup.unlucky));

    // normally, a 13 as your first roll should pass, but with Unlucky it's not enough. the 18
    // also fails because -5 from the aura and -5 from the second attempt. even a natural 20
    // can't save you from a -15, so this first Advance call should utterly fail.
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet());

    // remember, after the first roll fails on a turn and no subsequent rolls pass during
    // that same turn, then the next turn's rolls get +1.
    expect(state.mercyFactor).toStrictEqual(1);

    // the 12+1 burns the final Unlucky buff, so following it up with 13+1 overcomes the mere -5
    // from trying a second time on the same Advance call.
    state = advance(state);

    expect(state.checkedLocations).toStrictEqual(ImmutableSet([getLocs(allRegions[startRegion])[0]]));

    // our first roll failed, but then a roll passed, so this modifier should be reset.
    expect(state.mercyFactor).toStrictEqual(0);
  });

  test('positive energy factor should give extra movement', () => {
    const { locationNameLookup } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { energized, pack_rat, premium_can_of_prawn_food, pie_rat } = networkIdLookup;

    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;
    const pirateBakeSale = locationNameLookup.get('Pirate Bake Sale') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      checkedLocations: ImmutableSet([basketball, prawnStars]),
      userRequestedLocations: List([{ userSlot: 1, location: pirateBakeSale }]),
    });
    state = receiveItems(state, [
      energized,
      ...Range(0, 5).map(() => pack_rat),
      premium_can_of_prawn_food,
      pie_rat,
    ]);

    for (let i = 0; i < 5; i++) {
      state.prng = prngs.unlucky.prng;
      state = advance(state);
    }

    expect(state.currentLocation).toStrictEqual(pirateBakeSale);
  });

  test('negative energy factor should encumber movement', () => {
    const { allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      energyFactor: -3,
      prng: prngs._20_20_1_20_20_20_20_1.prng,
    });

    // 3 actions are "check, move, (movement penalty)".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 1)));

    // 3 actions are "check, move, (movement penalty)" again.
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 2)));

    // 3 actions are "fail, check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 3)));

    // 3 actions are "(movement penalty), check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 4)));

    // 3 actions are "check, move, check".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 6)));
  });

  test('positive food factor should grant one extra action', () => {
    const { allLocations, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      foodFactor: 2,
      prng: prngs.lucky.prng,
    });

    // 4 actions are "check, move, check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 2)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(2);

    // 4 actions are "check, move, check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 4)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(4);

    // 3 actions are "check, move, check".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 6)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(5);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(6);

    state = receiveItems(state, [networkIdLookup.well_fed]);

    // 4 actions are "move, check, move, check".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 8)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(7);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(8);
    expect(state.foodFactor).toStrictEqual(4);
  });

  test('negative food factor should subtract one action', () => {
    const { allLocations, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      foodFactor: -2,
      prng: prngs.lucky.prng,
    });

    // 2 actions are "check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 1)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(1);

    // 2 actions are "check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 2)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(2);

    // 3 actions are "check, move, check".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 4)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(3);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(4);

    state = receiveItems(state, [networkIdLookup.upset_tummy]);

    // 2 actions are "move, check".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 5)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(4);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(5);
    expect(state.foodFactor).toStrictEqual(-4);
  });

  test('distraction counter should waste entire round', () => {
    const { allLocations, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs.lucky.prng,
    });

    // distraction should also burn through your food factor.
    state = receiveItems(state, [networkIdLookup.well_fed]);

    // distraction counter won't go above 3.
    state = receiveItems(state, Range(0, 3).map(() => networkIdLookup.distracted));
    Range(0, 3).forEach(() => state = advance(state));
    state = receiveItems(state, Range(0, 2).map(() => networkIdLookup.distracted));
    Range(0, 2).forEach(() => state = advance(state));

    // 3 actions are "check, move, check"
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 2)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(1);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(2);
  });

  test('style factor should improve modifier', () => {
    const { allLocations, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs._6_11.prng,
    });

    state = receiveItems(state, Range(0, 2).map(() => networkIdLookup.stylish));

    // 3 actions are "check, move, check"
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet(startRegionLocs.slice(0, 2)));
    expect(allLocations[state.currentLocation].regionLocationKey[1]).toStrictEqual(1);
    expect(allLocations[state.targetLocationResult.location].regionLocationKey[1]).toStrictEqual(2);
  });

  test('go mode', () => {
    const { allLocations, allRegions, startRegion, victoryLocationsByYamlKey } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet;
    const victoryLocation = victoryLocationsByYamlKey.get('snakes_on_a_planet') ?? NaN;
    const lastItemYamlKey = 'mongoose_in_a_combat_spacecraft';
    let state = getTestStateWith({
      ...initialGameStateFor('snakes_on_a_planet'),
      receivedItemNetworkIds: List(allLocations
        .filter(l => l.unrandomizedProgressionItemYamlKey !== null && l.unrandomizedProgressionItemYamlKey !== lastItemYamlKey)
        .map(l => networkIdLookup[l.unrandomizedProgressionItemYamlKey ?? 'moon_shoes'])),
      prng: prngs.unlucky.prng,
    });

    // make a couple of steps where we have all items except the very last one. this is SOMEWHAT
    // YAML-dependent, but seriously, if you advance 2 times with rolls forced to be natural 1,
    // and that somehow brings you out of the starting region, then that's a BIG change.
    for (let i = 0; i < 2; i++) {
      state = advance(state);
      expect(allLocations[state.targetLocationResult.location].regionLocationKey[0]).toStrictEqual(startRegion);
      state.prng = prngs.unlucky.prng;
    }

    // now give it that last randomized item and see it shoot for the moon all the way through.
    state = receiveItems(state, [networkIdLookup[lastItemYamlKey]]);

    let advancesSoFar = 0;
    for (;;) {
      state.prng = prngs.lucky.prng;
      state = advance(state);
      if (state.locationIsChecked[victoryLocation]) {
        break;
      }

      // it's probably impossible for it to even go above 31, probably.
      expect(++advancesSoFar).toBeLessThan(50);
      expect(allRegions[allLocations[state.targetLocationResult.location].regionLocationKey[0]]).toHaveProperty('loc');
    }
  });

  test('user-requested locations should shift target', () => {
    const { locationNameLookup } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { pack_rat, premium_can_of_prawn_food } = networkIdLookup;

    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs.unlucky.prng,
    });

    const throwawayResult = addUserRequestedLocation(state.state, 1, prawnStars);
    expect(throwawayResult).toMatchObject({ kind: 'newly-added' });
    // should NOT be targeting Prawn Stars now, because we can't reach it out the gate.
    expect(throwawayResult.newState.targetLocationResult.location).not.toStrictEqual(prawnStars);

    // just restart it, giving it what's needed to reach Prawn Stars
    state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      checkedLocations: ImmutableSet([basketball]),
      receivedItemNetworkIds: List([
        ...Range(0, 5).map(() => pack_rat),
        premium_can_of_prawn_food,
      ]),
      prng: prngs.unlucky.prng,
    });
    const firstResult = addUserRequestedLocation(state, 1, prawnStars);
    state = firstResult.newState;
    const sameUserResult = addUserRequestedLocation(state, 1, prawnStars);
    state = sameUserResult.newState;
    expect(firstResult).toMatchObject({
      kind: 'newly-added',
    });
    expect(state.targetLocationResult.location).toStrictEqual(prawnStars);
    expect(state.targetLocationResult.reason).toStrictEqual('user-requested');
    expect(sameUserResult).toMatchObject({
      kind: 'already-requested',
      userSlots: [1],
    });
    expect(state.userRequestedLocations).toStrictEqual(List([
      { userSlot: 1, location: prawnStars },
    ]));
    const differentUserResult = addUserRequestedLocation(state, 2, prawnStars);
    state = differentUserResult.newState;
    expect(differentUserResult).toMatchObject({
      kind: 'already-requested',
      userSlots: [1],
    });
    expect(state.userRequestedLocations).toStrictEqual(List([
      { userSlot: 1, location: prawnStars },
      { userSlot: 2, location: prawnStars },
    ]));

    // teleport the rat over to Prawn Stars and have it do its thing (remember it's rolling all
    // natural 1s today).
    state.currentLocation = prawnStars;
    state = advance(state);

    // it should still be there, and it should still be our priority location.
    expect(state.currentLocation).toStrictEqual(prawnStars);
    expect(state.userRequestedLocations).toStrictEqual(List([
      { userSlot: 1, location: prawnStars },
      { userSlot: 2, location: prawnStars },
    ]));

    // now roll natural 20s.
    state.prng = prngs.lucky.prng;
    state = advance(state);

    expect(state.userRequestedLocations).toStrictEqual(List());
  });

  test('startled should move player towards start', () => {
    const { allRegions, startLocation, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const lastLocationInStartRegion = getLocs(allRegions[startRegion])[-1];
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),

      // force the first steps to move it towards the last reachable location in this region
      prng: prngs.unlucky.prng,
      userRequestedLocations: List([{ userSlot: 0, location: lastLocationInStartRegion }]),
    });

    state = advance(state);
    const middleLocation = state.currentLocation;
    state = advance(state);
    // if this next one fails, then it's because the YAML file changed too much.
    expect(state.currentLocation).not.toStrictEqual(lastLocationInStartRegion);

    // even though it's all high rolls, we shouldn't have any checks because the rat is hard-prioritizing.
    expect(state.checkedLocations).toStrictEqual(ImmutableSet());

    state = receiveItems(state, [networkIdLookup.startled]);
    expect(state.targetLocationResult.location).toStrictEqual(startLocation);

    // it used all its movement to get from middleLocation to here previously, so being startled
    // should cause it to use that same movement to get exactly back to middleLocation again.
    state = advance(state);
    expect(state.startledCounter).toStrictEqual(0);
    expect(state.currentLocation).toStrictEqual(middleLocation);
  });

  test('startled should take priority over distracted', () => {
    const { allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    const lastLocationInStartRegion = startRegionLocs.at(-1) ?? NaN;
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs.lucky.prng,
      currentLocation: lastLocationInStartRegion,
    });

    state = receiveItems(state, [
      networkIdLookup.startled,
      ...Range(0, 2).map(() => networkIdLookup.distracted),
    ]);

    // first step, we're startled out of our distraction.
    state = advance(state);
    const expectedStartledTarget = startRegionLocs.at(-10) ?? NaN;
    expect(state.startledCounter).toStrictEqual(0);
    expect(state.distractionCounter).toStrictEqual(1);
    expect(state.currentLocation).toStrictEqual(expectedStartledTarget);

    // second step, there's a new distraction that we hadn't gotten to yet.
    state = advance(state);
    // distraction burns a whole step
    expect(state.currentLocation).toStrictEqual(expectedStartledTarget);

    // now we're fine. 3 actions are "reorient, check, move".
    state = advance(state);
    expect(state.checkedLocations).toStrictEqual(ImmutableSet([expectedStartledTarget]));
    expect(state.currentLocation).not.toStrictEqual(expectedStartledTarget);
  });

  test.each(['smart', 'conspiratorial'] as const)('%s should resolve to nearest reachable if possible (regression test for #100)', (aura) => {
    const { allLocations, allRegions, locationNameLookup, startLocation, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const locationsBeforePrawnStars = getLocs(allRegions[allRegions[allLocations[locationNameLookup.get('Prawn Stars') ?? NaN].regionLocationKey[0]].connected.backward[0]]);
    const startRegionLocs = getLocs(allRegions[startRegion]);
    const initialGameState = initialGameStateFor('captured_goldfish') as Required<DefiningGameState>;
    const spoilerData: BitArray = aura === 'conspiratorial'
      ? initialGameState.locationIsTrap
      : initialGameState.locationIsProgression;
    const locationAfterStartLocation = startRegionLocs.at(1) ?? NaN;
    spoilerData[startLocation] = 1;
    spoilerData[locationAfterStartLocation] = 1;
    spoilerData[locationsBeforePrawnStars[0]] = 1;
    spoilerData[locationsBeforePrawnStars.at(-1) ?? NaN] = 1;
    let state = getTestStateWith({
      ...initialGameState,
      currentLocation: startRegionLocs.at(-1) ?? NaN,
    });

    // even though there's a target RIGHT on the other side, we still favor the nearest one that
    // we can already reach with what we currently have.
    state = receiveItems(state, [networkIdLookup[aura]]);
    expect(state.auraDrivenLocations).toStrictEqual(List([locationAfterStartLocation]));
    expect(state.targetLocationResult.location).toStrictEqual(locationAfterStartLocation);
    expect(state.targetLocationResult.reason).toStrictEqual('aura-driven');

    // do another one (required for the #100 test)
    state = receiveItems(state, [networkIdLookup[aura]]);
    expect(state.auraDrivenLocations).toStrictEqual(List([locationAfterStartLocation, startLocation]));
    expect(state.targetLocationResult.location).toStrictEqual(locationAfterStartLocation);
    expect(state.targetLocationResult.reason).toStrictEqual('aura-driven');

    // if there's nothing else that we can reach, then we should NOT target the unreachable one
    // that's just out of reach. it should just fizzle.
    state = receiveItems(state, [networkIdLookup[aura]]);
    expect(state.auraDrivenLocations).toStrictEqual(List([locationAfterStartLocation, startLocation]));
    expect(state.targetLocationResult.location).toStrictEqual(locationAfterStartLocation);
    expect(state.targetLocationResult.reason).toStrictEqual('aura-driven');

    // #100: it also shouldn't re-prioritize the same location after it's been checked. uniquely to
    // this version (and not the C# version that it's ported from), this will respond to the server
    // running a /send_location command. (we're probably still hopelessly lost for multiple active
    // sessions on the same slot, though).
    //
    // 2026-12-24 update: the fix has been moved. locations that were once aura-driven but had since
    // become checked for any reason are now ignored during advance. so the manner in which we were
    // testing this before ("make sure that we purge this list promptly") needs to change.
    state.checkedLocations = state.checkedLocations.add(startLocation);
    state = advance(state);
    expect(state.targetLocationResult.location).toStrictEqual(locationAfterStartLocation);
  });

  test('user-requested locations past clearable landmarks should block the player (regression test for #45)', () => {
    const { allLocations, allRegions, locationNameLookup, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { pack_rat } = networkIdLookup;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const locationsBeforePrawnStars = getLocs(allRegions[allRegions[allLocations[locationNameLookup.get('Prawn Stars') ?? NaN].regionLocationKey[0]].connected.backward[0]]);
    const startRegionLocs = getLocs(allRegions[startRegion]);

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      receivedItemNetworkIds: List(Range(0, 5).map(() => pack_rat)),
      currentLocation: startRegionLocs.at(-1) ?? NaN,
      userRequestedLocations: List([{ userSlot: 0, location: locationsBeforePrawnStars[1] }]),
    });

    // roll as low as possible for a few steps (not enough for the mercy factor to guarantee it).
    const FAILURE_COUNT = 3;
    for (let i = 0; i < FAILURE_COUNT; i++) {
      state.prng = prngs.unlucky.prng;
      state = advance(state);
    }

    // no cheating -- it actually has to clear the landmark first!
    expect(state.currentLocation).toStrictEqual(basketball);
    expect(state.targetLocationResult.reason).toStrictEqual('user-requested');

    // in fact, you know what, let's get a bit strict on exactly what needed to have happened here.
    // it really needed to TRY as much as possible at each step. the first one is less relevant to
    // what we're testing here since it depends on the details of target switching and movement, but
    // as long as FAILURE_COUNT is greater than 1, its last attempt should have spent all 3 actions
    // trying nothing but attempts at progressing towards its singular goal of helping the user out.
    expect(state.mercyFactor).toStrictEqual(FAILURE_COUNT);

    // enforce it to the extent that its PRNG state must literally look exactly like it would look
    // after rolling 3 times from where we forced it to start. no learned helplessness or anything.
    const expectedPrng = prngs.unlucky.prng.clone();
    uniformInt(expectedPrng, 1, 20);
    uniformInt(expectedPrng, 1, 20);
    uniformInt(expectedPrng, 1, 20);
    expect(state.prng.getState()).toStrictEqual(expectedPrng.getState());
  });

  // this test was added in the C# version after playtesting revealed it to feel WAY too punishing
  // when you exhaust everything available down one path of a fork and then have to backtrack to go
  // the other way. we kept it so that it still costs two actions if you do a check between two move
  // actions (as opposed to having the second piggyback on the one before it and not cost anything),
  // but it felt just about right to get 3 spaces of movement from one action if you're ONLY moving.
  test('long moves should be accelerated', () => {
    const { allRegions, locationNameLookup, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { pack_rat } = networkIdLookup;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const startRegionLocs = getLocs(allRegions[startRegion]);

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      receivedItemNetworkIds: List(Range(0, 5).map(() => pack_rat)),
      userRequestedLocations: List([{ userSlot: 0, location: basketball }]),
    });

    state = advance(state);

    // it needs to have moved forward 9 times.
    expect(state.currentLocation).toStrictEqual(startRegionLocs[9]);
  });

  test('user-requested location checks should bypass unreachable locations (regression test for #53)', () => {
    const { allRegions, locationNameLookup, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    const lastLocationBeforeBasketball = startRegionLocs.at(-1) ?? NaN;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      checkedLocations: ImmutableSet([lastLocationBeforeBasketball]),
      currentLocation: lastLocationBeforeBasketball,
      userRequestedLocations: List([
        { userSlot: 0, location: basketball },
        { userSlot: 1, location: lastLocationBeforeBasketball },
      ]),
      prng: prngs.unlucky.prng,
    });
    state = advance(state);

    expect(state.targetLocationResult.location).not.toStrictEqual(lastLocationBeforeBasketball);
  });

  test('startled should not move through locked locations', () => {
    const { locationNameLookup, startLocation } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { pack_rat, priceless_antique, pie_rat, pizza_rat, chef_rat } = networkIdLookup;

    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const angryTurtles = locationNameLookup.get('Angry Turtles') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;
    const restaurant = locationNameLookup.get('Restaurant') ?? NaN;
    const pirateBakeSale = locationNameLookup.get('Pirate Bake Sale') ?? NaN;
    const afterPirateBakeSale1 = locationNameLookup.get('After Pirate Bake Sale #1') ?? NaN;
    const bowlingBallDoor = locationNameLookup.get('Bowling Ball Door') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      currentLocation: afterPirateBakeSale1,
      receivedItemNetworkIds: List([
        ...Range(0, 40).map(() => pack_rat),
        priceless_antique,
        pie_rat,
        pizza_rat,
        chef_rat,
      ]),
      checkedLocations: ImmutableSet([
        basketball,
        angryTurtles,
        restaurant,
        bowlingBallDoor,
      ]),
    });
    for (let i = 0; i < 100; i++) {
      state = receiveItems(state, [networkIdLookup.startled]);
      state = advance(state);
      if (state.currentLocation === startLocation) {
        break;
      }
    }

    for (const action of state.outgoingAnimatableActions) {
      if (action.type !== 'move') {
        continue;
      }

      expect.soft(action.toLocation).not.toStrictEqual(pirateBakeSale);
      expect.soft(action.toLocation).not.toStrictEqual(prawnStars);
    }
  });

  test('received items should apply auras', () => {
    const initialGameState = initialGameStateFor('captured_goldfish');
    const aurasGrantedByItemNetworkId = new Map(initialGameState.aurasGrantedByItemNetworkId);
    function networkIdForItemWithAuras(auras: readonly AutopelagoAura[]) {
      const networkId = aurasGrantedByItemNetworkId.size;
      aurasGrantedByItemNetworkId.set(networkId, auras);
      return networkId;
    }
    const rat_poison = networkIdForItemWithAuras([
      'upset_tummy', 'upset_tummy', 'upset_tummy', 'unlucky', 'startled', 'startled', 'startled', 'sluggish',
    ]);
    const bag_of_powdered_sugar = networkIdForItemWithAuras([
      'well_fed', 'energized', 'energized', 'energized',
    ]);
    const weapons_grade_folding_chair = networkIdForItemWithAuras([
      'confident',
    ]);
    const itchy_iron_wool_sweater = networkIdForItemWithAuras([
      'stylish', 'distracted', 'sluggish',
    ]);
    let state = getTestStateWith({
      ...initialGameState,
      aurasGrantedByItemNetworkId,
    });

    state = receiveItems(state, [
      // upset_tummy, upset_tummy, upset_tummy, unlucky, startled, startled, startled, sluggish
      rat_poison,

      // well_fed, energized, energized, energized
      bag_of_powdered_sugar,

      // confident
      weapons_grade_folding_chair,

      // stylish, distracted, sluggish
      itchy_iron_wool_sweater,

      // confident
      weapons_grade_folding_chair,
    ]);

    expect.soft(state.foodFactor).toStrictEqual(-10);
    expect.soft(state.luckFactor).toStrictEqual(-1);
    expect.soft(state.startledCounter).toStrictEqual(3);
    expect.soft(state.energyFactor).toStrictEqual(10); // 5 canceled by the first confidence!
    expect.soft(state.styleFactor).toStrictEqual(2);
    expect.soft(state.distractionCounter).toStrictEqual(0); // canceled by the first confidence!
    expect.soft(state.hasConfidence).toStrictEqual(true);
  });

  test('regression test for #92, which was an issue with the "closest reachable unchecked" logic', () => {
    const { allLocations, allRegions, locationNameLookup } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.snakes_on_a_planet;
    const regionLocsByYamlKey = stricterObjectFromEntries(allRegions.map(r => [r.yamlKey, getLocs(r)]));
    const { pack_rat, giant_novelty_scissors, ninja_rat, chef_rat, computer_rat, notorious_r_a_t } = networkIdLookup;

    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const angryTurtles = locationNameLookup.get('Angry Turtles') ?? NaN;
    const restaurant = locationNameLookup.get('Restaurant') ?? NaN;
    const bowlingBallDoor = locationNameLookup.get('Bowling Ball Door') ?? NaN;
    const capturedGoldfish = locationNameLookup.get('Captured Goldfish') ?? NaN;
    const beforeGoldfish2 = locationNameLookup.get('Before Goldfish #2') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('snakes_on_a_planet'),
      currentLocation: beforeGoldfish2,
      receivedItemNetworkIds: List([
        giant_novelty_scissors,
        ninja_rat,
        chef_rat,
        computer_rat,
        notorious_r_a_t,
        ...Range(0, 14).map(() => pack_rat),
      ]),
      checkedLocations: ImmutableSet([
        basketball,
        angryTurtles,
        restaurant,
        bowlingBallDoor,
        capturedGoldfish,
        ...regionLocsByYamlKey.before_basketball,
        ...regionLocsByYamlKey.before_prawn_stars,
        ...regionLocsByYamlKey.before_angry_turtles,
        ...regionLocsByYamlKey.after_restaurant,
        ...regionLocsByYamlKey.before_captured_goldfish,

        ...regionLocsByYamlKey.after_pirate_bake_sale.slice(3),
        ...regionLocsByYamlKey.before_computer_interface.slice(-3),
      ]),
      prng: prngs.lucky.prng,
    });

    // the rat has everything it needs to make a few location checks. make sure it does that and
    // doesn't instead go into a loop like it was seen doing before.
    const initialCheckedLocationCount = state.checkedLocations.size;
    const locationWasVisited = new BitArray(allLocations.length);
    for (;;) {
      state = advance(state);
      if (state.checkedLocations.size > initialCheckedLocationCount) {
        break;
      }

      // this part ensures that the test will not loop forever
      const currentLocation = state.currentLocation;
      expect(locationWasVisited[currentLocation]).toStrictEqual(0);
      locationWasVisited[currentLocation] = 1;
    }
  });

  // this is a regression test for an issue that appeared before the first release of this rewrite:
  // there's a discrepancy between the code that finds the best target location and the code that
  // finds the route to such location.
  test.each(['top', 'bottom'] as const)('edge case test for routing beyond unchecked landmarks (%s route)', (side) => {
    const { locationNameLookup } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { pack_rat, priceless_antique, pizza_rat, pie_rat, chef_rat } = networkIdLookup;

    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;
    const angryTurtles = locationNameLookup.get('Angry Turtles') ?? NaN;
    const pirateBakeSale = locationNameLookup.get('Pirate Bake Sale') ?? NaN;
    const restaurant = locationNameLookup.get('Restaurant') ?? NaN;
    const bowlingBallDoor = locationNameLookup.get('Bowling Ball Door') ?? NaN;

    const checkedLocations = side === 'top'
      ? [basketball, prawnStars, pirateBakeSale]
      : [basketball, angryTurtles, restaurant];

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      currentLocation: basketball,
      receivedItemNetworkIds: List([
        ...Range(0, 40).map(() => pack_rat),
        priceless_antique,
        pizza_rat,
        pie_rat,
        chef_rat,
      ]),
      checkedLocations: ImmutableSet(checkedLocations),
      userRequestedLocations: List([
        { userSlot: 0, location: bowlingBallDoor },
      ]),
    });

    for (let i = 0; i < 10; i++) {
      state.prng = prngs.lucky.prng;
      state = advance(state);
      if (state.locationIsChecked[bowlingBallDoor]) {
        break;
      }
    }

    expect(state.checkedLocations).toContain(bowlingBallDoor);
  });

  test('hyper-focus should override aura-driven and user-requested', () => {
    const { startLocation, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    const initialGameState = initialGameStateFor('captured_goldfish');
    const userRequestedLocation = startRegionLocs.at(-1) ?? NaN;
    const auraDrivenLocation = startRegionLocs.at(-2) ?? NaN;
    (initialGameState.locationIsTrap as BitArray)[auraDrivenLocation] = 1;
    let state = getTestStateWith({
      ...initialGameState,
      prng: prngs.unlucky.prng,
    });

    state = addUserRequestedLocation(state, 0, userRequestedLocation).newState;
    expect(state.targetLocationResult.location).toStrictEqual(userRequestedLocation);
    state = receiveItems(state, [networkIdLookup.conspiratorial]);
    expect(state.targetLocationResult.location).toStrictEqual(auraDrivenLocation);
    state = setOrClearHyperFocusLocation(state.state, startLocation);
    expect(state.targetLocationResult.location).toStrictEqual(startLocation);
    state = setOrClearHyperFocusLocation(state.state, startLocation);
    expect(state.targetLocationResult.location).toStrictEqual(auraDrivenLocation);
    state = setOrClearHyperFocusLocation(state.state, startLocation);
    state = advance(state);
    expect(state.targetLocationResult.location).toStrictEqual(startLocation);
    state.prng = prngs.lucky.prng;
    state = advance(state);
    expect(state.hyperFocusLocation).toBeNull();
    expect(state.targetLocationResult.location).toStrictEqual(auraDrivenLocation);
  });

  test('reaching unchecked focused location with no remaining actions should not remove its focus (regression test for #134)', () => {
    const { startLocation, allRegions, startRegion } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const startRegionLocs = getLocs(allRegions[startRegion]);
    const userRequestedLocation = startRegionLocs.at(6) ?? NaN;
    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs.unlucky.prng,
    });

    // target a location that we can only reach by spending all our actions (and so we can't make an
    // attempt for it the same turn that we reach it).
    state = addUserRequestedLocation(state, 0, userRequestedLocation).newState;
    state = addUserRequestedLocation(state, 0, startLocation).newState;
    state = advance(state);
    expect.soft(state.targetLocationResult.location).toStrictEqual(userRequestedLocation);
    expect.soft(state.prng.getState()).toStrictEqual(prngs.unlucky.prng.getState());
    state = advance(state);
    expect.soft(state.checkedLocations.size).toStrictEqual(0);
    expect.soft(state.targetLocationResult.location).toStrictEqual(userRequestedLocation);
  });

  test('targeting unchecked landmarks should not allow the rat to pass without checking them (regression test for #152)', () => {
    const { locationNameLookup } = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK.captured_goldfish;
    const { rat_pack, priceless_antique, pie_rat } = networkIdLookup;
    const basketball = locationNameLookup.get('Basketball') ?? NaN;
    const prawnStars = locationNameLookup.get('Prawn Stars') ?? NaN;
    const pirateShip = locationNameLookup.get('Pirate Bake Sale') ?? NaN;
    const afterPirateShip14 = locationNameLookup.get('After Pirate Bake Sale #14') ?? NaN;

    let state = getTestStateWith({
      ...initialGameStateFor('captured_goldfish'),
      prng: prngs.unlucky.prng,
      receivedItemNetworkIds: List([
        rat_pack,
        priceless_antique,
        pie_rat,
      ]),
    });

    state = addUserRequestedLocation(state, 0, afterPirateShip14).newState;
    state = addUserRequestedLocation(state, 0, basketball).newState;
    state = addUserRequestedLocation(state, 0, pirateShip).newState;
    state = addUserRequestedLocation(state, 0, prawnStars).newState;
    expect(state.targetLocationResult.location).toStrictEqual(basketball);
  });
});

function advance(state: DefiningGameState) {
  return makeFull($advance(state));
}

function receiveItems(state: FullState, items: Iterable<number>) {
  return makeFull($receiveItems({ ...state, items }));
}

function addUserRequestedLocation(state: DefiningGameState, userSlot: number, location: number) {
  const baseResult = $addUserRequestedLocation(state, userSlot, location);
  return {
    ...baseResult,
    newState: makeFull(baseResult.newState),
  };
}

function setOrClearHyperFocusLocation(state: DefiningGameState, location: number) {
  return makeFull({
    ...state,
    ...$setOrClearHyperFocusLocation(state, location),
  });
}

function getTestStateWith(initialData: Partial<DefiningGameState>): FullState {
  const state = makeFull(createInitialState(initialData));

  // tests are ported from the C# version which has a more primitive version of "do we need to burn
  // an action to figure out the new target location?": whereas it just checks to see if the target
  // location changed since the end of the previous turn, we actually simulate the rat spending an
  // action every time its state changed in a way that could theoretically affect the target - even
  // if the target didn't change! ...but I want the tests as close to the C# version as possible for
  // the initial port (at least), so by default let's set it up so that we DON'T burn actions.
  return makeFull(createInitialState({
    ...state,
    previousTargetLocationEvidence: state.targetLocationEvidence,
  }));
}

function initialGameStateFor(victoryLocationYamlKey: VictoryLocationYamlKey): Partial<DefiningGameState> {
  const defs = BAKED_DEFINITIONS_BY_VICTORY_LANDMARK[victoryLocationYamlKey];
  return {
    defs,
    lactoseIntolerant: false,
    victoryLocationYamlKey,
    aurasGrantedByItemNetworkId: new Map(ALL_AURAS.map(aura => [networkIdLookup[aura], [aura]])),
    uniqueItemsByNetworkId: new Map([...BAKED_DEFINITIONS_FULL.uniqueItemsByYamlKey.keys()].map(yamlKey => [networkIdLookup[yamlKey], yamlKey])),
    ratCountByItemNetworkId: new Map([...BAKED_DEFINITIONS_FULL.uniqueItemsByYamlKey.entries()]
      .map(([yamlKey, item]) => [networkIdLookup[yamlKey], BAKED_DEFINITIONS_FULL.bakedRatCountByItemForCompatOnly.get(item.name)] as const)
      .filter((([_, ratCount]) => typeof ratCount === 'number') as ((x: unknown) => x is [number, number]))),
    locationIsProgression: new BitArray(defs.allLocations.length),
    locationIsTrap: new BitArray(defs.allLocations.length),
    foodFactor: 0,
    luckFactor: 0,
    energyFactor: 0,
    styleFactor: 0,
    distractionCounter: 0,
    startledCounter: 0,
    hasConfidence: false,
    mercyFactor: 0,
    sluggishCarryover: false,
    processedReceivedItemCount: 0,
    currentLocation: defs.startLocation,
  };
}

const prngs = {
  lucky: {
    rolls: Array<number>(8).fill(20),
    prng: xoroshiro128plusFromState([-1771948076, -285776121, 74720295, -1842210148]),
  },
  unlucky: {
    rolls: Array<number>(8).fill(1),
    prng: xoroshiro128plusFromState([110412471, 1130388068, -1591035982, 1997136400]),
  },
  _8_13_18_9_13: {
    rolls: [8, 13, 18, 9, 13],
    prng: xoroshiro128plusFromState([-1796786197, 968774573, 301784831, 2049717482]),
  },
  _13_18_20_12_13: {
    rolls: [13, 18, 20, 12, 13],
    prng: xoroshiro128plusFromState([1464423090, -986313637, 1654351542, -859231019]),
  },
  _20_20_1_20_20_20_20_1: {
    rolls: [20, 20, 1, 20, 20, 20, 20, 1],
    prng: xoroshiro128plusFromState([721066624, -315573484, -1770911155, -50848825]),
  },
  _6_11: {
    rolls: [6, 11],
    prng: xoroshiro128plusFromState([-1170094942, -569190855, 990179148, -182617468]),
  },
} as const;

// noinspection JSUnusedLocalSymbols
function _prngThatWillRoll(vals: readonly number[]): RandomGenerator {
  const candidates = Array.from(vals).fill(0);
  let maxMatch = 0;
  let match = 0;
  let result: RandomGenerator = xoroshiro128plus(1);
  let prng = result;
  while (match < candidates.length) {
    [candidates[match], prng] = pureUniformInt(prng, 1, 20);
    if (candidates[match] === vals[match]) {
      ++match;
      if (match > maxMatch) {
        console.log(result.getState(), '-->', vals.slice(0, match));
        maxMatch = match;
      }
    }
    else {
      result = prng;
      match = 0;
    }
  }

  return result;
}
