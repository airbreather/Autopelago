import type { AutopelagoDefinitions } from '../data/resolved-definitions';
import type { DefiningGameState } from './defining-state';

interface KillPlayerBeginPatchOptions {
  defs: Pick<AutopelagoDefinitions, 'startLocation'>;
}
export function killPlayerBeginPatch({ defs }: KillPlayerBeginPatchOptions): Partial<DefiningGameState> {
  return {
    currentLocation: defs.startLocation,
    foodFactor: 0,
    luckFactor: 0,
    energyFactor: 0,
    styleFactor: 0,
    distractionCounter: 0,
    startledCounter: 0,
    hasConfidence: false,
    mercyFactor: 0,
    sluggishCarryover: false,
  };
}

interface KillPlayerEndPatchOptions {
  cause: string | null;
}
export function killPlayerEndPatch({ cause }: KillPlayerEndPatchOptions): Partial<DefiningGameState> {
  return {
    impendingDoom: false,
    outgoingDeathCause: cause,
  };
}
