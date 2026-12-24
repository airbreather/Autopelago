import BitArray from '@bitarray/typedarray';
import Queue from 'yocto-queue';
import type { DefiningGameState } from './defining-state';
import { killPlayerBeginPatch } from './rat-poison';
import type { RegionLocks } from './region-locks';

interface ReceiveItemsOptions {
  state: DefiningGameState;
  regionLocks: Pick<RegionLocks, 'regionIsHardLocked'>;
  canEventuallyAdvance: boolean;
  items: Iterable<number>;
}
export function receiveItemsPatch({ state, regionLocks, canEventuallyAdvance, items }: ReceiveItemsOptions): DefiningGameState {
  const { defs } = state;
  const { allLocations } = defs;
  if (!canEventuallyAdvance) {
    const receivedItemNetworkIds = state.receivedItemNetworkIds.push(...items);
    return {
      ...state,
      receivedItemNetworkIds,
      processedReceivedItemCount: receivedItemNetworkIds.size,
    };
  }

  const result = { ...state };
  result.outgoingAuraDrivenLocations = result.outgoingAuraDrivenLocations.withMutations((oa) => {
    result.auraDrivenLocations = result.auraDrivenLocations.withMutations((a) => {
      result.receivedItemNetworkIds = result.receivedItemNetworkIds.withMutations((r) => {
        const auraLookup = state.aurasGrantedByItemNetworkId;
        const locs = allLocations;
        const checkedLocations = state.checkedLocations;
        let auraDrivenLocationsSet: Set<number> | null = null;
        let visitedProgression: BitArray | null = null;
        let visitedTrap: BitArray | null = null;
        function addLocation(include: Readonly<BitArray>, visited: BitArray) {
          const { regionIsHardLocked } = regionLocks;
          const q = new Queue<number>();

          function tryEnqueue(loc: number) {
            if (visited[loc]) {
              return;
            }

            if (!regionIsHardLocked[locs[loc].regionLocationKey[0]]) {
              q.enqueue(loc);
            }

            visited[loc] = 1;
          }

          tryEnqueue(result.currentLocation);
          for (let loc = q.dequeue(); loc !== undefined; loc = q.dequeue()) {
            if (include[loc] && !checkedLocations.has(loc) && !(auraDrivenLocationsSet ??= new Set(a)).has(loc)) {
              a.push(loc);
              oa.push(loc);
              auraDrivenLocationsSet.add(loc);
              break;
            }

            for (const [c] of locs[loc].connected.all) {
              tryEnqueue(c);
            }
          }
        }

        for (const id of items) {
          r.push(id);
          if (r.size <= result.processedReceivedItemCount) {
            continue;
          }

          const aurasGranted = auraLookup.get(id);
          if (!aurasGranted) {
            continue;
          }

          let subtractConfidence = false;
          let addConfidence = false;
          for (const aura of aurasGranted) {
            let stopProcessingAurasForThisItem = false;
            switch (aura) {
              case 'well_fed':
                result.foodFactor += 5;
                break;

              case 'upset_tummy':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  result.foodFactor -= 5;
                }

                break;

              case 'lucky':
                ++result.luckFactor;
                break;

              case 'unlucky':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  --result.luckFactor;
                }

                break;

              case 'energized':
                result.energyFactor += 5;
                break;

              case 'sluggish':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  result.energyFactor -= 5;
                }

                break;

              case 'distracted':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  ++result.distractionCounter;
                }

                break;

              case 'stylish':
                result.styleFactor += 2;
                break;

              case 'startled':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  ++result.startledCounter;
                }

                break;

              case 'smart':
                addLocation(result.locationIsProgression, visitedProgression ??= new BitArray(locs.length));
                break;

              case 'conspiratorial':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  addLocation(result.locationIsTrap, visitedTrap ??= new BitArray(locs.length));
                }
                break;

              case 'confident':
                addConfidence = true;
                break;

              case 'poison':
                if (result.hasConfidence) {
                  subtractConfidence = true;
                }
                else {
                  Object.assign(result, killPlayerBeginPatch({ defs }));
                  if (!result.impendingDoom) {
                    result.impendingDoom = true;
                    result.outgoingAnimatableActions = result.outgoingAnimatableActions.push({
                      type: 'death',
                      cause: 'just-poisoned',
                    });
                  }
                  // items with a 'poison' aura also generally have other negative auras that would apply if
                  // poison weren't special (either because it's been disabled or because the client is on an
                  // older version before this was added). so once we see 'poison', we stop processing more
                  // auras on the same item so that the player doesn't respawn with a bunch of debuffs that
                  // they received immediately before dying should have cleared them all.
                  stopProcessingAurasForThisItem = true;
                }
                break;
            }
            if (stopProcessingAurasForThisItem) {
              break;
            }
          }

          if (subtractConfidence) {
            result.hasConfidence = false;
          }

          if (addConfidence) {
            result.hasConfidence = true;
          }
        }

        // Startled is extremely punishing. after a big release, it can be very annoying to just
        // sit there and wait for too many turns in a row. same concept applies to Distracted.
        result.startledCounter = Math.min(result.startledCounter, 3);
        result.distractionCounter = Math.min(result.distractionCounter, 3);
      });
    });
  });

  result.processedReceivedItemCount = result.receivedItemNetworkIds.size;
  return result;
}
