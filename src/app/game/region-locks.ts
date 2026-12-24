import BitArray from '@bitarray/typedarray';
import Queue from 'yocto-queue';
import type { AutopelagoUniqueItemKey } from '../data/items';
import { bitArraysEqual } from '../utils/equal-helpers';
import type { DefiningGameState } from './defining-state';
import { buildRequirementIsSatisfied } from './location-routing';

export interface RegionLocks {
  readonly regionIsHardLocked: Readonly<BitArray>;
  readonly regionIsLandmarkWithRequirementSatisfied: Readonly<BitArray>;
  readonly regionIsLandmarkWithRequirementUnsatisfied: Readonly<BitArray>;
}

export function regionLocksEqual(a: RegionLocks, b: RegionLocks) {
  if (a === b) {
    return true;
  }

  return bitArraysEqual(a.regionIsHardLocked, b.regionIsHardLocked)
    && bitArraysEqual(a.regionIsLandmarkWithRequirementSatisfied, b.regionIsLandmarkWithRequirementSatisfied)
    && bitArraysEqual(a.regionIsLandmarkWithRequirementUnsatisfied, b.regionIsLandmarkWithRequirementUnsatisfied);
}

interface RegionLocksOptions {
  state: Pick<DefiningGameState, 'defs'>;
  receivedUniqueItems: ReadonlySet<AutopelagoUniqueItemKey>;
  ratCount: number;
  allLocationsAreChecked: boolean;
}
export function regionLocks({ state, receivedUniqueItems, ratCount, allLocationsAreChecked }: RegionLocksOptions) {
  const { defs: { allRegions, startRegion } } = state;
  const isSatisfied = buildRequirementIsSatisfied(receivedUniqueItems, ratCount, allLocationsAreChecked);
  const regionIsHardLocked = new BitArray(allRegions.length);
  const regionIsLandmarkWithRequirementSatisfied = new BitArray(allRegions.length);
  const regionIsLandmarkWithRequirementUnsatisfied = new BitArray(allRegions.length);
  for (let i = 0; i < allRegions.length; i++) {
    regionIsHardLocked[i] = 1;
    const region = allRegions[i];
    if ('requirement' in region) {
      if (isSatisfied(region.requirement)) {
        regionIsLandmarkWithRequirementSatisfied[i] = 1;
      }
      else {
        regionIsLandmarkWithRequirementUnsatisfied[i] = 1;
      }
    }
  }
  const visited = new BitArray(allRegions.length);
  const q = new Queue<number>();

  function tryEnqueue(r: number) {
    if (!visited[r]) {
      q.enqueue(r);
      visited[r] = 1;
    }
  }

  tryEnqueue(startRegion);
  for (let r = q.dequeue(); r !== undefined; r = q.dequeue()) {
    if (regionIsLandmarkWithRequirementUnsatisfied[r]) {
      continue;
    }
    regionIsHardLocked[r] = 0;
    const region = allRegions[r];
    for (const [r] of region.connected.all) {
      tryEnqueue(r);
    }
  }
  return {
    regionIsHardLocked,
    regionIsLandmarkWithRequirementSatisfied,
    regionIsLandmarkWithRequirementUnsatisfied,
  };
}
